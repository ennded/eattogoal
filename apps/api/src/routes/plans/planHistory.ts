import type { Types } from 'mongoose';
import { MealHistoryModel } from '../../models/MealHistory.js';
import type { PlanDayDocument } from '../../models/MealPlan.js';
import { indiaToday } from '../../services/planner/planDates.js';
import type { PlanDoc } from './planHelpers.js';

// The meals the user is expected to eat. The planner reads them so it does not repeat dishes.

/** One row for each recipe meal of these days. Running it again adds nothing. */
async function addRows(userId: Types.ObjectId, planId: Types.ObjectId, days: PlanDayDocument[]): Promise<void> {
  const operations = days.flatMap((day) =>
    day.meals
      .filter((meal) => meal.kind === 'recipe')
      .map((meal) => ({
        updateOne: {
          filter: { userId, date: day.date, slot: meal.slot, recipeId: meal.recipeId! },
          update: { $setOnInsert: { planId }, $set: { portion: meal.portion } },
          upsert: true,
        },
      })),
  );
  if (operations.length === 0) return;
  try {
    await MealHistoryModel.bulkWrite(operations, { ordered: false });
  } catch (err) {
    // Two requests at the same moment: the row is already there, which is what we want.
    if ((err as { code?: number }).code !== 11000) throw err;
  }
}

/**
 * On approval. A plan that took over from another one replaces the rows after the day it was approved: that day and the
 * days before stay as they were.
 */
export async function writeHistory(plan: PlanDoc): Promise<void> {
  const from = plan.replaces ? indiaToday(plan.approvedAt!) : plan.weekStart;
  if (plan.replaces) await MealHistoryModel.deleteMany({ userId: plan.userId, planId: plan.replaces, date: { $gt: from } });
  await addRows(plan.userId, plan._id, plan.days.filter((day) => day.date >= from));
}

/** After a change of one day of the active plan: the dishes that are gone leave the history, the new ones come in. */
export async function updateHistoryDay(plan: PlanDoc, day: PlanDayDocument): Promise<void> {
  const now = day.meals.flatMap((meal) => (meal.kind === 'recipe' ? [{ slot: meal.slot, recipeId: meal.recipeId! }] : []));
  await MealHistoryModel.deleteMany({ userId: plan.userId, date: day.date, ...(now.length > 0 ? { $nor: now } : {}) });
  await addRows(plan.userId, plan._id, [day]);
}
