import type { Types } from 'mongoose';
import type { PlanBuiltWith } from '@eat2goal/shared';
import { MealPlanModel, type StoredBuiltWith } from '../../models/MealPlan.js';
import { open, seal, unreadable } from '../healthVault.js';

// The targets a plan was made with are the user's own targets, so they are encrypted like the profile. The budget is not.

const NUMBERS = ['calories', 'protein', 'fat', 'carbs'] as const;

interface PlanKeys {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
}
const contextOf = ({ _id, userId }: PlanKeys) => `plan|${userId.toString()}|${_id.toString()}|builtWith`;

export function sealBuiltWith(plan: PlanKeys, { calories, protein, fat, carbs, weeklyBudgetInr }: PlanBuiltWith): StoredBuiltWith {
  return { weeklyBudgetInr, sealed: seal({ calories, protein, fat, carbs }, contextOf(plan), 256) };
}

/** undefined: an older plan without these numbers. Plain numbers are read only on a plan that was never encrypted. */
export function openBuiltWith(plan: PlanKeys & { builtWith?: StoredBuiltWith }): PlanBuiltWith | undefined {
  const stored = plan.builtWith;
  if (!stored) return undefined;
  const { weeklyBudgetInr, sealed } = stored;
  if (sealed !== undefined && NUMBERS.some((name) => stored[name] !== undefined)) throw unreadable();
  const numbers = (sealed === undefined ? stored : open(sealed, contextOf(plan))) as Partial<PlanBuiltWith> | null;
  const [calories, protein, fat, carbs] = NUMBERS.map((name) => numbers?.[name]);
  if (calories == null || protein == null || fat == null || carbs == null) throw unreadable();
  return { calories, protein, fat, carbs, weeklyBudgetInr };
}

const notesContextOf = ({ _id, userId }: PlanKeys) => `plan|${userId.toString()}|${_id.toString()}|wantedNotes`;
/** The lines about "Foods I want" can show an allergy, so they are encrypted too. */
export const sealWantedNotes = (plan: PlanKeys, lines: readonly string[]): string => seal([...lines], notesContextOf(plan), 1024);
export const openWantedNotes = (plan: PlanKeys & { wantedNotes?: string }): string[] =>
  plan.wantedNotes === undefined ? [] : (open(plan.wantedNotes, notesContextOf(plan)) as string[]);

/** For encrypt-profiles. The same steps as `encryptOldProfiles`. */
export async function encryptOldPlans(save: boolean) {
  const counts = { old: 0, encrypted: 0, unreadable: 0, changedMeanwhile: 0 };
  for await (const plan of MealPlanModel.find({ builtWith: { $exists: true } }).select('userId builtWith').lean().cursor()) {
    try {
      const numbers = openBuiltWith(plan)!;
      if (plan.builtWith!.sealed !== undefined) {
        counts.encrypted += 1;
        continue;
      }
      const builtWith = sealBuiltWith(plan, numbers);
      if (JSON.stringify(openBuiltWith({ ...plan, builtWith })) !== JSON.stringify(numbers)) throw unreadable();
      counts.old += 1;
      if (!save) continue;
      // Not a change of the plan for the user: its time of change stays.
      const { matchedCount } = await MealPlanModel.updateOne({ _id: plan._id, 'builtWith.sealed': { $exists: false } }, { $set: { builtWith } }, { timestamps: false });
      if (matchedCount === 0) counts.changedMeanwhile += 1;
    } catch (err) {
      if ((err as { code?: unknown }).code !== 'PROFILE_UNREADABLE') throw err;
      counts.unreadable += 1;
    }
  }
  return counts;
}
