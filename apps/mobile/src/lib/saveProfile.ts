import { useCallback, useState } from 'react';
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { caloriesNeedNewPlan, type CalorieChange, type CurrentPlanResponse } from '@eat2goal/shared';
import { useAuthStore } from '../stores/authStore';
import { useInstamartStore } from '../stores/instamartStore';
import { ApiError, NetworkError, waitProblem } from './api';
import { numbersChanged } from './planAdvice';
import { indiaToday } from './planDates';
import { fetchCurrentPlan, shownPlan, unfitDishes, type UnfitDish } from './planService';
import type { Profile } from './profileService';

/** Said when a save failed. The screen keeps what the user typed. */
export function notSavedText(err: unknown): string {
  const reason =
    waitProblem(err)?.message ??
    (err instanceof NetworkError || (err instanceof ApiError && err.status < 500) ? err.message : 'Something went wrong on our side.');
  return `Not saved. ${reason} What you entered is still here.`;
}

/** What to tell the user after a save. */
export interface SavedChange {
  profile: Profile;
  calories: CalorieChange | null;
  /** null: no plan yet. undefined: the plan could not be loaded. */
  plan: CurrentPlanResponse | null | undefined;
  unfit: UnfitDish[];
  /** Ask if the user wants a new plan. */
  offerPlan: boolean;
}

interface SaveOptions {
  /** The planner uses this answer itself (goal, food, people), so a new plan is offered for any change. */
  affectsDishes?: boolean;
}

/** A plan needs new numbers: 50 kcal or more away from what it was made with. Without that number: from before this save. */
function planIsOff(plan: CurrentPlanResponse, profile: Profile): boolean {
  const change = profile.calorieChange;
  const shown = shownPlan(plan)!;
  if (!change) return false;
  // Protein and budget are kept out: only the calories count after a small change.
  if (shown.builtWith) return numbersChanged(shown, { ...shown.builtWith, calories: change.after }, undefined);
  return caloriesNeedNewPlan(change.before, change.after);
}

function describe(profile: Profile, plan: SavedChange['plan'], { affectsDishes = false }: SaveOptions): SavedChange {
  const change = profile.calorieChange;
  return {
    profile,
    calories: change && change.before !== change.after ? change : null,
    plan,
    unfit: unfitDishes(plan, indiaToday()),
    offerPlan: Boolean(plan) && !profile.weightLossPaused && (affectsDishes || planIsOff(plan!, profile)),
  };
}

/**
 * Saves a change of the profile, then loads the plan again: the server marks the dishes that do not fit any more. A plan that
 * could not be loaded is not a failed save.
 */
export function useSaveProfile<P extends Profile>(options: SaveOptions, onSaved: (saved: SavedChange, answer: P) => void) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id);
  const loadPlan = useCallback(async () => {
    const plan = await fetchCurrentPlan().catch(() => undefined);
    if (plan !== undefined && userId === useAuthStore.getState().user?.id) queryClient.setQueryData(['plan', userId], plan);
    return plan;
  }, [queryClient, userId]);

  const save = useMutation({
    mutationFn: async (send: () => Promise<P>) => {
      const answer = await send();
      if (userId === useAuthStore.getState().user?.id) queryClient.setQueryData(['profile', userId], answer);
      for (const key of ['targets', 'weights', 'dishes', 'recipe', 'grocery']) void queryClient.invalidateQueries({ queryKey: [key, userId] });
      return { answer, saved: describe(answer, await loadPlan(), options) };
    },
    onSuccess: ({ saved, answer }) => onSaved(saved, answer),
  });
  const [checking, setChecking] = useState(false);
  /** Looks at the plan again, after it could not be loaded. */
  const checkPlan = async (saved: SavedChange) => {
    setChecking(true);
    const plan = await loadPlan();
    setChecking(false);
    onSaved(describe(saved.profile, plan, options), saved.profile as P);
  };
  return { save, checkPlan, checking };
}

/** "Yes" in the health check: a plan that was on the phone must not be shown as advice any more. */
export async function hidePlan(queryClient: QueryClient, userId: string | undefined): Promise<void> {
  useInstamartStore.getState().reset();
  queryClient.removeQueries({ queryKey: ['recipe', userId] });
  queryClient.removeQueries({ queryKey: ['dishes', userId] });
  // Screens that are still open lose the plan at once, and ask the server, which answers with the doctor message.
  await Promise.all(['plan', 'targets', 'grocery', 'profile'].map((key) => queryClient.resetQueries({ queryKey: [key, userId] }).catch(() => undefined)));
}
