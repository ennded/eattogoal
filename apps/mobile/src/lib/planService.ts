import {
  currentPlanResponseSchema,
  planResponseSchema,
  saveCaloriesRequestSchema,
  targetsResponseSchema,
  type CurrentPlanResponse,
  type MealType,
  type PlanMealResponse,
  type PlanResponse,
  type TargetsResponse,
} from '@eat2goal/shared';
import { ApiError, NetworkError, apiRequest, noContent } from './api';

/** GET /plans/current. Returns null when there is no plan yet (the API answers 404 NO_PLAN). */
export async function fetchCurrentPlan(): Promise<CurrentPlanResponse | null> {
  try {
    return await apiRequest('/plans/current', currentPlanResponseSchema);
  } catch (err) {
    if (err instanceof ApiError && err.code === 'NO_PLAN') return null;
    throw err;
  }
}

export interface BuildOptions {
  /** The user agreed to a new draft next to the approved plan. The approved one stays until the draft is approved. */
  replaceApproved?: boolean;
  /** Prefer low-cost dishes. The API answers NO_CHEAPER_PLAN when the week does not get cheaper. */
  cheaper?: boolean;
}

/** POST /plans: builds a draft that starts today. */
export function buildPlan(options: BuildOptions = {}): Promise<PlanResponse> {
  return apiRequest('/plans', planResponseSchema, { method: 'POST', body: options });
}

/** DELETE /plans/:id: "Keep my old plan". Only a draft can be deleted. */
export function deleteDraft(planId: string): Promise<null> {
  return apiRequest(`/plans/${planId}`, noContent, { method: 'DELETE' });
}

/** The plan to look at: the draft that waits to replace the approved plan, else the plan itself. */
export function shownPlan(current: CurrentPlanResponse | null | undefined): PlanResponse | null | undefined {
  return current?.pendingDraft ?? current;
}

/** Puts a new or changed plan in the saved answer. A draft never pushes out an approved plan: it waits next to it. */
export function withPlan(current: CurrentPlanResponse | null | undefined, next: PlanResponse): CurrentPlanResponse {
  return current?.status === 'approved' && next.status === 'draft' ? { ...current, pendingDraft: next } : next;
}

/** POST /plans/:id/approve. Safe to call again. */
export function approvePlan(planId: string): Promise<PlanResponse> {
  return apiRequest(`/plans/${planId}/approve`, planResponseSchema, { method: 'POST', body: {} });
}

export interface SwapRequest {
  date: string;
  slot: MealType;
}

/** POST /plans/:id/swap: the server picks the new recipe and answers with the whole updated plan. */
export function swapMeal(planId: string, ref: SwapRequest): Promise<PlanResponse> {
  return apiRequest(`/plans/${planId}/swap`, planResponseSchema, { method: 'POST', body: ref });
}

/** The dish a slot shows: the main dish, not an added protein side. */
export function mainMeal(meals: PlanMealResponse[]): PlanMealResponse | undefined {
  return meals.find((meal) => meal.kind !== 'side') ?? meals[0];
}

/** The main dish of one day and slot of a plan. */
export function findMainMeal(plan: PlanResponse, ref: SwapRequest): PlanMealResponse | undefined {
  const day = plan.days.find((d) => d.date === ref.date);
  return mainMeal(day?.meals.filter((meal) => meal.slot === ref.slot) ?? []);
}

/** Tells two dishes apart, so a changed meal can be noticed. */
export function mealKey(meal: PlanMealResponse | undefined): string {
  return meal ? `${meal.kind}:${meal.recipeId ?? meal.foodId ?? ''}:${meal.name}` : 'none';
}

export interface SwapOutcome {
  /** The changed plan, or the current plan loaded again (see `swapped`). */
  plan: CurrentPlanResponse | null;
  /** False when the reloaded plan showed the meal had already changed, so no swap was sent. */
  swapped: boolean;
}

/**
 * Swaps one meal. With `recheck` (after an offline, timeout or server error) the current plan is loaded
 * first: the first swap may have reached the server even though its answer was lost. If the meal already
 * changed, that plan is shown and no second swap is sent.
 */
export async function swapMealSafely(
  planId: string,
  ref: SwapRequest,
  shownMeal: PlanMealResponse,
  recheck: boolean,
): Promise<SwapOutcome> {
  if (recheck) {
    const current = await fetchCurrentPlan();
    const fresh = shownPlan(current);
    if (!fresh || fresh.id !== planId || mealKey(findMainMeal(fresh, ref)) !== mealKey(shownMeal)) {
      return { plan: current, swapped: false };
    }
  }
  return { plan: await swapMeal(planId, ref), swapped: true };
}

/**
 * What the swap sheet does with an error:
 * - retry: offline, timeout or server fault. "Try again" is offered (it reloads the plan first).
 * - final: the same answer would come again (no other recipe, a treat meal). Only Close.
 * - reload: the plan changed or can no longer be swapped. The sheet closes, a message shows, the plan is loaded again.
 * - redirect: the user belongs on another screen (doctor message, About you).
 */
export type SwapErrorKind = 'retry' | 'final' | 'reload' | 'redirect';

const RELOAD_CODES = new Set(['PLAN_CHANGED', 'PLAN_OUTDATED', 'PLAN_EXPIRED', 'PLAN_APPROVED', 'NOT_FOUND', 'MEAL_NOT_FOUND']);

export function swapErrorKind(err: unknown): SwapErrorKind {
  if (!(err instanceof ApiError)) return 'retry';
  if (redirectForPlanError(err, 'swap')) return 'redirect';
  if (RELOAD_CODES.has(err.code)) return 'reload';
  return err.status >= 500 ? 'retry' : 'final';
}

/** GET /profile/targets: the daily numbers the plan is compared to. */
export function fetchTargets(): Promise<TargetsResponse> {
  return apiRequest('/profile/targets', targetsResponseSchema);
}

/** PUT /profile/calories. The API checks the limits again. Answers with the new targets. */
export function saveCalories(calories: number): Promise<TargetsResponse> {
  return apiRequest('/profile/calories', targetsResponseSchema, { method: 'PUT', body: saveCaloriesRequestSchema.parse({ calories }) });
}

/** An answer in the 400s will be the same the second time, so only other failures are tried once more. */
export function shouldRetry(failureCount: number, err: Error): boolean {
  return failureCount < 1 && !(err instanceof ApiError && err.status < 500);
}

export type PlanAction = 'load' | 'build' | 'approve' | 'swap';

/**
 * Some answers mean the user belongs on another screen: the doctor message (out of scope), or
 * Home, which opens the first About you step that is missing.
 */
export function redirectForPlanError(err: unknown, action: PlanAction): '/about-you/doctor' | '/home' | null {
  if (!(err instanceof ApiError)) return null;
  if (err.code === 'NOT_ELIGIBLE') return '/about-you/doctor';
  if (err.code === 'HEALTH_CHECK_REQUIRED' || err.code === 'ABOUT_YOU_INCOMPLETE') return '/home';
  // On build, "not found" is the profile. On approve it is the plan.
  if (err.code === 'NOT_FOUND' && action === 'build') return '/home';
  return null;
}

export interface PlanProblem {
  title: string;
  message: string;
  offline: boolean;
  /** What helps: load the plan again, build a new one, or just try the same thing again. */
  fix: 'reload' | 'rebuild' | 'retry';
}

const KNOWN_PROBLEMS: Record<string, Omit<PlanProblem, 'offline'>> = {
  PLAN_ALREADY_APPROVED: {
    title: 'You already have an approved plan',
    message: 'A plan for these days is already approved. Reload to see it.',
    fix: 'reload',
  },
  PLAN_CHANGED: {
    title: 'Your plan was just changed',
    message: 'It was updated somewhere else at the same time. Reload it, then try again.',
    fix: 'reload',
  },
  PLAN_EXPIRED: {
    title: 'This plan is over',
    message: 'Its last day has passed. Build a new plan to keep going.',
    fix: 'rebuild',
  },
  PLAN_OUTDATED: {
    title: 'Your plan is out of date',
    message: 'Some meals no longer fit your answers. Build a new plan that does.',
    fix: 'rebuild',
  },
  PLAN_REPLACED: {
    title: 'You have a newer plan',
    message: 'This plan was replaced. Reload to see your current plan.',
    fix: 'reload',
  },
  NO_CHEAPER_PLAN: {
    title: 'No cheaper plan right now',
    message: 'We could not find a cheaper week that still fits your targets and food choices. Your plan stays the same.',
    fix: 'retry',
  },
  NO_RECIPES: {
    title: 'No meals fit your choices yet',
    message: 'We could not find recipes that fit your diet, allergies and dislikes.',
    fix: 'retry',
  },
  NO_SAFE_PLAN: {
    title: 'We need a little more to plan safely',
    message:
      'The dishes that are safe for your allergies cannot reach your daily targets for a whole week yet, and we never relax an allergy rule. You can change your calories or budget in Profile and try again, or ask a dietitian for help.',
    fix: 'retry',
  },
  NOT_FOUND: {
    title: 'We could not find this plan',
    message: 'It may have been replaced. Reload to see your current plan.',
    fix: 'reload',
  },
};

/** After a failed swap the plan is loaded again by itself, so these messages say so instead of asking for Reload. */
const SWAP_PROBLEMS: Record<string, Omit<PlanProblem, 'offline'>> = {
  NO_ALTERNATIVE: {
    title: 'No other meal fits',
    message: 'We could not find another dish for this meal that fits your targets and food choices. Your plan stays the same.',
    fix: 'retry',
  },
  PLAN_CHANGED: {
    title: 'Your plan was just changed',
    message: 'It was updated somewhere else at the same time, so we loaded the latest version. Check the meal, then swap again if you like.',
    fix: 'retry',
  },
  PLAN_APPROVED: {
    title: 'This plan is already approved',
    message: "Meals can't be swapped after you approve. We loaded your latest plan.",
    fix: 'retry',
  },
  NOT_FOUND: { title: 'This plan was replaced', message: 'We loaded your current plan.', fix: 'retry' },
  MEAL_NOT_FOUND: { title: 'This meal is no longer in your plan', message: 'We loaded your latest plan.', fix: 'retry' },
};

const FALLBACK_TITLE: Record<PlanAction, string> = {
  load: "We couldn't load your plan",
  build: "We couldn't build your plan",
  approve: "We couldn't approve your plan",
  swap: "We couldn't swap this meal",
};

/** A clear title, message and next step for every failure. */
export function describePlanError(err: unknown, action: PlanAction): PlanProblem {
  if (err instanceof NetworkError) {
    return { title: "Can't reach Eat2Goal", message: err.message, offline: true, fix: 'retry' };
  }
  const code = err instanceof ApiError ? err.code : '';
  const known = (action === 'swap' ? SWAP_PROBLEMS[code] : undefined) ?? KNOWN_PROBLEMS[code];
  if (known) return { ...known, offline: false };
  // Messages in the 400s are written for the user. A server fault gets our own text.
  const message =
    err instanceof ApiError && err.status >= 400 && err.status < 500
      ? err.message
      : 'Something went wrong on our side. Your answers are saved, so nothing is lost.';
  return { title: FALLBACK_TITLE[action], message, offline: false, fix: 'retry' };
}
