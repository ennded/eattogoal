import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MealPlanModel } from '../models/MealPlan.js';
import { ProfileModel } from '../models/Profile.js';
import { keyFingerprint, setHealthKeys, useHealthKeyOfEnv } from '../services/healthVault.js';
import { openBuiltWith } from '../services/planner/builtWith.js';
import { readProfile, updateProfile } from '../services/profile/profileStore.js';
import { clearMongoCollections, startMongoMemory, stopMongoMemory } from '../test/mongoMemory.js';
import { encryptProfiles } from './encryptProfiles.js';

// Made-up rows, as they were before encryption.

const KEY = 'a'.repeat(64);
const TARGETS = { calcVersion: '1.0.0', calories: 1834, protein: 71, fat: 51, carbs: 269, bmr: 1300, tdee: 1834 };
let lines: string[];
let questions: string[];
const run = (apply: boolean, answer = 'yes', key = KEY) =>
  encryptProfiles(key, apply, { log: (line) => void lines.push(line), ask: async (question) => (questions.push(question), answer) });
const everything = async () => JSON.stringify([await ProfileModel.collection.find().sort({ _id: 1 }).toArray(), await MealPlanModel.collection.find().sort({ _id: 1 }).toArray()]);

async function oldUser({ answers = false } = {}) {
  const userId = new Types.ObjectId();
  const foodId = new Types.ObjectId();
  await ProfileModel.collection.insertOne({
    userId, __v: 0, name: 'Zorawar', mainGoal: 'lose', addOns: [], age: 37, sex: 'male', heightCm: 171, weightKg: 83.7, weightsHistory: [{ date: new Date('2026-12-01T06:00:00Z'), weightKg: 83.7 }],
    dietType: 'veg', allergens: ['peanut'], dislikes: ['karela'], avoidFoodIds: [foodId], healthEligible: true, targets: TARGETS, region: 'pan_indian', weeklyBudgetInr: 3000, pinnedMeals: [], aboutYouComplete: true,
    ...(answers ? { healthAnswersEncrypted: 'old-secret' } : {}),
  } as never);
  const updatedAt = new Date('2026-12-01T00:00:00Z');
  const { insertedId } = await MealPlanModel.collection.insertOne({ userId, updatedAt, builtWith: { calories: 1834, protein: 71, fat: 51, carbs: 269, weeklyBudgetInr: 3000 } } as never);
  return { userId, foodId, planId: insertedId };
}

beforeAll(startMongoMemory, 60_000);
beforeEach(() => {
  lines = [];
  questions = [];
  setHealthKeys({ 1: KEY });
});
afterEach(clearMongoCollections);
afterAll(stopMongoMemory);

describe('encrypt-profiles', () => {
  it('the preview shows the counts and the fingerprint, and writes nothing', async () => {
    await oldUser({ answers: true });
    await oldUser();
    const before = await everything();
    expect(await run(false)).toBe(false);
    expect(lines).toEqual([
      `Key fingerprint: ${keyFingerprint(KEY)}`,
      'Profiles: 2 to encrypt, 0 encrypted already',
      'Plans: 2 to encrypt, 0 encrypted already',
      'Old detailed health answers (healthAnswersEncrypted) to delete: 1',
      'Nothing was saved. Add -- --apply to save.',
    ]);
    expect(questions).toEqual([]);
    expect(await everything()).toBe(before);
  });

  it('asks for a typed yes, and says what is deleted forever. Anything else saves nothing', async () => {
    await oldUser({ answers: true });
    const before = await everything();
    for (const answer of ['', 'y', 'no']) expect(await run(true, answer)).toBe(false);
    expect(questions[0]).toBe('Type yes to encrypt 1 profiles and 1 plans, and to delete 1 old detailed health answers. They will be deleted forever. There is no backup: ');
    expect(await everything()).toBe(before);
  });

  it('encrypts everything, keeps every answer, never prints one, and a second run does nothing', async () => {
    const { userId, foodId, planId } = await oldUser({ answers: true });
    const before = await readProfile(userId.toString());
    expect(await run(true)).toBe(true);
    expect(lines.slice(-2)).toEqual(['Saved: 1 profiles and 1 plans encrypted, 1 old health answers deleted.', 'Checked: no old profile or plan is left.']);

    const after = await everything();
    // The encrypted text is random hex, which can have 1834 in it by chance. So only the number on its own counts.
    const secrets = /Zorawar|karela|peanut|83\.7|(?<![0-9a-f])1834(?![0-9a-f])|lose|healthAnswersEncrypted|old-secret/;
    expect(JSON.stringify(TARGETS)).toMatch(secrets);
    expect(after).not.toMatch(secrets);
    expect(after).toContain('pan_indian');
    expect(await readProfile(userId.toString())).toEqual(before);
    expect(before!.avoidFoodIds.map(String)).toEqual([foodId.toString()]);
    const plan = (await MealPlanModel.findById(planId).lean())!;
    expect(openBuiltWith(plan)).toEqual({ calories: 1834, protein: 71, fat: 51, carbs: 269, weeklyBudgetInr: 3000 });
    expect(plan.updatedAt).toEqual(new Date('2026-12-01T00:00:00Z'));
    expect(lines.concat(questions).join('\n')).not.toMatch(/Zorawar|karela|peanut|83\.7|1834/);

    expect(await run(true)).toBe(false);
    expect(lines.at(-1)).toBe('There is nothing to do.');
    expect(questions).toHaveLength(1);
    expect(await everything()).toBe(after);
  });

  it('goes on where a run was cut off', async () => {
    const done = await oldUser();
    await updateProfile(done.userId.toString(), () => undefined);
    await oldUser();
    await run(true);
    expect(lines).toContain('Profiles: 1 to encrypt, 1 encrypted already');
    expect(lines.at(-1)).toBe('Checked: no old profile or plan is left.');
  });

  it('stops before the question when the key is not the one of the encrypted rows, or a row is damaged', async () => {
    const done = await oldUser();
    await run(true);
    await oldUser({ answers: true });
    const before = await everything();
    const other = 'b'.repeat(64);
    setHealthKeys({ 1: other });
    await expect(run(true, 'yes', other)).rejects.toThrow(/2 rows cannot be read.*Nothing was changed/);
    setHealthKeys({ 1: KEY });
    expect(await everything()).toBe(before);
    await ProfileModel.collection.updateOne({ userId: done.userId }, { $set: { allergens: [] } });
    await expect(run(true)).rejects.toThrow(/1 rows cannot be read/);
    expect(questions).toHaveLength(1);
  });

  it('needs the key, and never shows it', () => {
    expect(() => useHealthKeyOfEnv({})).toThrow(/HEALTH_ENCRYPTION_KEY is missing/);
    expect(() => useHealthKeyOfEnv({ HEALTH_ENCRYPTION_KEY: 'my-short-key' })).toThrow(/^(?!.*my-short-key)/);
  });
});

describe('the target numbers of a plan', () => {
  it('open only for their own plan and user, and damaged ones are an error', async () => {
    const [a, b] = [await oldUser(), await oldUser()];
    await run(true);
    const [mine, other] = [(await MealPlanModel.findById(a.planId).lean())!, (await MealPlanModel.findById(b.planId).lean())!];
    const code = (builtWith: object) => {
      try {
        return openBuiltWith({ ...mine, builtWith: builtWith as never });
      } catch (err) {
        return (err as { code: string }).code;
      }
    };
    expect(code(other.builtWith!)).toBe('PROFILE_UNREADABLE');
    expect(code({ weeklyBudgetInr: 3000 })).toBe('PROFILE_UNREADABLE');
    expect(code({ ...mine.builtWith, calories: 1834 })).toBe('PROFILE_UNREADABLE');
  });
});
