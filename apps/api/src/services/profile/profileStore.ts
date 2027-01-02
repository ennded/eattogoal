import { setTimeout as wait } from 'node:timers/promises';
import { Types } from 'mongoose';
import { ApiError } from '../../middleware/errorHandler.js';
import { ProfileModel, type IProfile, type ProfileRow } from '../../models/Profile.js';
import { open, seal, unreadable } from '../healthVault.js';

// The only code that reads and writes profiles (profileStore.test.ts checks it). Body and health answers are encrypted
// here, field by field. Everything else of the app works with an opened IProfile.

/** Encrypted field -> the size its text is filled up to, so the length does not show the answer. */
const PAD = {
  name: 256, age: 64, sex: 64, heightCm: 64, weightKg: 64, weightsHistory: 1024, targetWeightKg: 64, targetDate: 64, mainGoal: 64, addOns: 256,
  activityLevel: 64, workoutDaysPerWeek: 64, targets: 256, dietType: 64, allergens: 256, dislikes: 256, avoidFoodIds: 256, wantFoodIds: 256, healthEligible: 64,
} as const satisfies Partial<Record<keyof IProfile, number>>;
export type SealedField = keyof typeof PAD;
export const SEALED_FIELDS = Object.keys(PAD) as SealedField[];

const PLAIN_FIELDS = [
  'foodStyle', 'region', 'weeklyBudgetInr', 'householdSize', 'treatMealsPerWeek', 'dataProcessingConsent', 'consentedAt', 'pinnedMeals', 'aboutYouComplete',
] as const satisfies (keyof IProfile)[];
type PlainField = (typeof PLAIN_FIELDS)[number];

/** Added after the first encrypted rows were saved. An encrypted row without it has no answer yet; the next save adds it. */
const ADDED_LATER: readonly SealedField[] = ['wantFoodIds'];

/** An answer that is not there yet is an empty list in these. */
const LISTS: readonly string[] = ['addOns', 'allergens', 'dislikes', 'avoidFoodIds', 'wantFoodIds', 'weightsHistory', 'pinnedMeals'];

/** A save that loses to another one this many times gives up. */
export const MAX_TRIES = 10;

const contextOf = (userId: Types.ObjectId, field: SealedField) => `profile|${userId.toString()}|${field}`;

/** Also a half-damaged row counts as encrypted, so it is an error and never an old row without answers. */
const isMarked = (row: ProfileRow): boolean => row.sealed !== undefined || row.rev !== undefined;

/** Opens a row. Throws PROFILE_UNREADABLE when any answer is missing, or is there as a plain value on an encrypted row. */
function openRow<K extends SealedField>(row: ProfileRow, fields: readonly K[]): Pick<IProfile, K | PlainField | 'userId'> {
  const marked = isMarked(row);
  if (marked) {
    const { sealed, rev } = row;
    if (typeof sealed !== 'object' || sealed === null || typeof rev !== 'number') throw unreadable();
    for (const field of SEALED_FIELDS) {
      const notThereYet = ADDED_LATER.includes(field) && sealed[field] === undefined;
      if ((typeof sealed[field] !== 'string' && !notThereYet) || row[field] !== undefined) throw unreadable();
    }
  }
  const profile: Record<string, unknown> = { userId: row.userId };
  const put = (field: string, value: unknown) => {
    if (value != null) profile[field] = value;
    else if (LISTS.includes(field)) profile[field] = [];
  };
  for (const field of fields) {
    const sealed = row.sealed?.[field];
    put(field, !marked ? row[field] : sealed === undefined ? undefined : open(sealed, contextOf(row.userId, field)));
  }
  for (const field of PLAIN_FIELDS) put(field, row[field]);
  return profile as unknown as Pick<IProfile, K | PlainField | 'userId'>;
}

const sealAll = (userId: Types.ObjectId, profile: IProfile): Record<string, string> =>
  Object.fromEntries(SEALED_FIELDS.map((field) => [field, seal(profile[field], contextOf(userId, field), PAD[field])]));

const NO_PLAIN_ANSWERS = Object.fromEntries(SEALED_FIELDS.map((field) => [field, 1 as const]));

/** True: saved. False: the row was changed or made by someone else since it was read. One write, all or nothing. */
async function saveRow(row: ProfileRow | null, userId: Types.ObjectId, profile: IProfile): Promise<boolean> {
  const plain = Object.fromEntries(PLAIN_FIELDS.flatMap((field) => (profile[field] === undefined ? [] : [[field, profile[field]]])));
  const $set = { ...plain, sealed: sealAll(userId, profile), rev: (row?.rev ?? 0) + 1 };
  if (row) {
    const asRead = row.rev === undefined ? { rev: { $exists: false }, sealed: { $exists: false } } : { rev: row.rev };
    return (await ProfileModel.updateOne({ _id: row._id, ...asRead }, { $set, $unset: NO_PLAIN_ANSWERS })).matchedCount === 1;
  }
  try {
    // A new id never matches, so this only adds. The unique index on userId refuses a second profile.
    await ProfileModel.updateOne({ _id: new Types.ObjectId(), userId }, { $set }, { upsert: true, setDefaultsOnInsert: false });
    return true;
  } catch (err) {
    if ((err as { code?: number }).code === 11000) return false;
    throw err;
  }
}

/** The profile, with only these encrypted answers opened. null: this user has no profile. */
export async function readProfile<K extends SealedField = SealedField>(userId: string, fields: readonly K[] = SEALED_FIELDS as K[]) {
  const row = await ProfileModel.findOne({ userId }).lean<ProfileRow>();
  return row && openRow(row, fields);
}

/**
 * Changes a profile in one step. `change` gets the newest answers and edits them. It runs again when another save came first,
 * so it must not do anything else. When it throws, nothing is saved. `create`: a user without a profile gets one; else the
 * answer is null.
 */
export async function updateProfile(userId: string, change: (profile: IProfile) => void, { create = false } = {}): Promise<IProfile | null> {
  const owner = new Types.ObjectId(userId);
  for (let attempt = 1; attempt <= MAX_TRIES; attempt += 1) {
    const row = await ProfileModel.findOne({ userId: owner }).lean<ProfileRow>();
    if (!row && !create) return null;
    const profile: IProfile = openRow(row ?? ({ userId: owner, aboutYouComplete: false } as ProfileRow), SEALED_FIELDS);
    change(profile);
    if (await saveRow(row, owner, profile)) return profile;
    // Not all at the same moment again.
    await wait(Math.random() * 10 * attempt);
  }
  throw new ApiError(409, 'PROFILE_BUSY', 'Your answers were changed somewhere else at the same time. Nothing was saved. Please try again.');
}

/** For update-recipes: the diet and allergens of every user. */
export async function readAllDiets(): Promise<Map<string, Pick<IProfile, 'dietType' | 'allergens'>>> {
  const diets = new Map<string, Pick<IProfile, 'dietType' | 'allergens'>>();
  for await (const row of ProfileModel.find().lean<ProfileRow[]>().cursor()) {
    const { dietType, allergens } = openRow(row as ProfileRow, ['dietType', 'allergens']);
    diets.set((row as ProfileRow).userId.toString(), { dietType, allergens });
  }
  return diets;
}

/**
 * For encrypt-profiles. Looks at every row: an old one is encrypted in memory, opened again and compared. With `save` it then
 * replaces the row, in one write. `unreadable`: encrypted rows that do not open, or old ones that do not come back the same.
 */
export async function encryptOldProfiles(save: boolean) {
  const counts = { old: 0, encrypted: 0, unreadable: 0, changedMeanwhile: 0 };
  for await (const found of ProfileModel.find().lean<ProfileRow[]>().cursor()) {
    const row = found as ProfileRow;
    try {
      const profile = openRow(row, SEALED_FIELDS);
      if (isMarked(row)) {
        counts.encrypted += 1;
        continue;
      }
      const again = openRow({ _id: row._id, userId: row.userId, rev: 1, sealed: sealAll(row.userId, profile) } as ProfileRow, SEALED_FIELDS);
      if (SEALED_FIELDS.some((field) => JSON.stringify(again[field]) !== JSON.stringify(profile[field]))) throw unreadable();
      counts.old += 1;
      if (save && !(await saveRow(row, row.userId, profile))) counts.changedMeanwhile += 1;
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      counts.unreadable += 1;
    }
  }
  return counts;
}

/** The old detailed health answers. Nothing reads them. */
const OLD_HEALTH_ANSWERS = { healthAnswersEncrypted: { $exists: true } };
export const countOldHealthAnswers = (): Promise<number> => ProfileModel.countDocuments(OLD_HEALTH_ANSWERS).exec();
export const deleteOldHealthAnswers = async (): Promise<number> =>
  (await ProfileModel.updateMany(OLD_HEALTH_ANSWERS, { $unset: { healthAnswersEncrypted: 1 } })).modifiedCount;
