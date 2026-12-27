import { z } from 'zod';
import { addOnCardSchema, mainGoalCardSchema, type GoalSelection } from '@eat2goal/shared';
import { ApiError, apiRequest } from './api';
import { toSelection } from './goalRules';
import { useGoalStore } from '../stores/goalStore';

// The API answers with the whole profile. Only the goal fields matter here.
const savedGoalsSchema = z.object({
  mainGoal: mainGoalCardSchema,
  addOns: z.array(addOnCardSchema),
});
export type SavedGoals = z.infer<typeof savedGoalsSchema>;

/** PUT /profile/goals: the same call and body as the web app. */
export function saveGoals(selection: GoalSelection): Promise<SavedGoals> {
  return apiRequest('/profile/goals', savedGoalsSchema, { method: 'PUT', body: selection });
}

/**
 * Sends the picks kept on the phone to the server. The picks are removed only after the server
 * has them, so a failed save is never lost: it is tried again on the next call.
 * Returns true when something was saved. Throws when the save fails.
 */
export async function syncPendingGoals(): Promise<boolean> {
  const { mainGoal, addOns } = useGoalStore.getState();
  const selection = toSelection({ mainGoal, addOns });
  if (!selection) return false;
  try {
    await saveGoals(selection);
  } catch (err) {
    // Not safe at the saved weight. The goal on the server stays, and the app must not ask again on every start.
    if (!(err instanceof ApiError && err.code === 'GOAL_NOT_SAFE')) throw err;
    useGoalStore.getState().clearGoals();
    return false;
  }
  useGoalStore.getState().clearGoals();
  return true;
}

