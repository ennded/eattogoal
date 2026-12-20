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

/** GET /profile. Returns null when the user has no profile yet (the API answers 404). */
export async function fetchSavedGoals(): Promise<SavedGoals | null> {
  try {
    return await apiRequest('/profile', savedGoalsSchema);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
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
  await saveGoals(selection);
  useGoalStore.getState().clearGoals();
  return true;
}

/** Used on Home: 'saved' when the server has goals for this user, 'missing' when they must pick them. */
export async function checkGoalsOnServer(): Promise<'saved' | 'missing'> {
  if (await syncPendingGoals()) return 'saved';
  return (await fetchSavedGoals()) ? 'saved' : 'missing';
}
