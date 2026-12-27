import type { Types } from 'mongoose';
import { WEEK_DAYS } from '@eat2goal/shared';
import { ApiError } from '../../middleware/errorHandler.js';
import { InstamartOrderModel, InstamartPreviewModel } from '../../models/Instamart.js';
import { MealPlanModel } from '../../models/MealPlan.js';
import { addDays } from './planDates.js';

/**
 * Approved plans that hold their days. A plan approved before the grocery list existed has no saved grams:
 * the user is told to build a new plan, so the old one must not block that.
 */
const LOCKED = { status: 'approved', grocery: { $exists: true } } as const;

/** Plans that share at least one day with the 7 days from `weekStart`. */
export const sharesDaysWith = (weekStart: Date) => ({ $gt: addDays(weekStart, -WEEK_DAYS), $lt: addDays(weekStart, WEEK_DAYS) });

/** Approved plans that a newer approved plan took over from. They are history, not active. */
export async function replacedPlanIds(userId: string): Promise<string[]> {
  return (await MealPlanModel.distinct('replaces', { userId, status: 'approved', replaces: { $exists: true } })).map(String);
}

/** The active approved plans on the 7 days from `weekStart`. */
export async function approvedOn(userId: string, weekStart: Date): Promise<Types.ObjectId[]> {
  const replaced = await replacedPlanIds(userId);
  const plans = await MealPlanModel.find({ userId, ...LOCKED, _id: { $nin: replaced }, weekStart: sharesDaysWith(weekStart) })
    .select('_id')
    .lean();
  return plans.map((p) => p._id);
}

export function planReplacedError(): ApiError {
  return new ApiError(409, 'PLAN_REPLACED', 'You approved a newer plan. Load your plan again.');
}

export async function assertNotReplaced(planId: Types.ObjectId): Promise<void> {
  if (await MealPlanModel.exists({ replaces: planId, status: 'approved' })) throw planReplacedError();
}

/** While an order is being placed or paid, its groceries must stay the ones on the list. */
export async function assertNoOpenOrder(userId: string, now: Date): Promise<void> {
  if (await InstamartOrderModel.exists({ userId, active: true, holdUntil: { $gt: now } })) {
    throw new ApiError(409, 'ORDER_IN_PROGRESS', 'You have a grocery order in progress. Wait for it to finish, then change your meals.');
  }
}

/** A cart preview counts only while its plan is active and the grocery list is the one it was made from. */
export async function assertCurrentList({ planId, listVersion = 0 }: { planId: Types.ObjectId; listVersion?: number }): Promise<void> {
  await assertNotReplaced(planId);
  const plan = await MealPlanModel.findById(planId, { 'grocery.version': 1 }).lean();
  if (plan && (plan.grocery?.version ?? 0) !== listVersion) {
    throw new ApiError(409, 'PREVIEW_OUTDATED', 'You changed a meal, so your grocery list is different now. Check prices again.');
  }
}

/** Were groceries for this plan ordered in the app? Failed and cancelled orders do not count. */
export async function groceryOrderOf(userId: string, planId: Types.ObjectId): Promise<'placed' | 'open' | undefined> {
  // Orders from before planId was saved are found through their preview.
  const previewIds = (await InstamartPreviewModel.find({ userId, planId }).select('_id').lean()).map((p) => p._id);
  const statuses = await InstamartOrderModel.distinct('status', { userId, $or: [{ planId }, { previewId: { $in: previewIds } }] });
  if (statuses.includes('placed')) return 'placed';
  return statuses.some((s) => s === 'placing' || s === 'awaiting_payment' || s === 'unknown') ? 'open' : undefined;
}
