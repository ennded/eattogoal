import {
  changedPlanResponseSchema,
  currentPlanResponseSchema,
  planDishesResponseSchema,
  planResponseSchema,
  saveCaloriesRequestSchema,
  targetsResponseSchema,
  type ChangedPlanResponse,
  type CurrentPlanResponse,
  type MealType,
  type OwnDishPortion,
  type PlanDayResponse,
  type PlanDishesResponse,
  type PlanMealResponse,
  type PlanResponse,
  type TargetsResponse,
} from '@eat2goal/shared';
import { ApiError, NetworkError, apiRequest, noContent, waitProblem } from './api';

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

/** Longer than other requests: plans are made one at a time, so this one may have to wait for others. */
export const BUILD_TIMEOUT_MS = 90_000;

/** POST /plans: builds a draft. The server picks the first day: today, or tomorrow when an approved plan covers today. */
export function buildPlan(options: BuildOptions = {}): Promise<PlanResponse> {
  return apiRequest('/plans', planResponseSchema, { method: 'POST', body: options, timeoutMs: BUILD_TIMEOUT_MS });
}

/** DELETE /plans/:id: "Keep my old plan". Only a draft can be deleted. */
export function deleteDraft(planId: string): Promise<null> {
  return apiRequest(`/plans/${planId}`, noContent, { method: 'DELETE' });
}

/** The plan to look at: the draft that waits to replace the approved plan, else the plan itself. */
export function shownPlan(current: CurrentPlanResponse | null | undefined): PlanResponse | null | undefined {
  return current?.pendingDraft ?? current;
}

/** Today's meals, when the plan on screen starts later: they stay as they are in the plan that was active before it. */
export function todayBefore(current: CurrentPlanResponse | null | undefined, today: string): PlanDayResponse | undefined {
  if (!current || shownPlan(current)!.days.some((d) => d.date === today)) return undefined;
  return current.days.find((d) => d.date === today) ?? (current.today?.date === today ? current.today : undefined);
}

/**
 * Puts a new or changed plan in the saved answer. A draft never pushes out an approved plan: it waits next to it. A changed
 * approved plan keeps the draft that waits, today's meals from before and the grocery order.
 */
export function withPlan(current: CurrentPlanResponse | null | undefined, next: CurrentPlanResponse): CurrentPlanResponse {
  if (current?.status !== 'approved') return next;
  if (next.status === 'draft') return { ...current, pendingDraft: next };
  if (current.id !== next.id) return next;
  const { pendingDraft, today, groceryOrder } = current;
  return { ...(pendingDraft ? { pendingDraft } : {}), ...(today ? { today } : {}), ...(groceryOrder ? { groceryOrder } : {}), ...next };
}

/**
 * The plan a change of this day belongs to, with that day in it. Up to today that is the approved plan, also while a draft
 * waits. Today can be a day of the plan before it: then it is put in front of the week.
 */
export function planForDay(current: CurrentPlanResponse | null | undefined, date: string, today: string): PlanResponse | null | undefined {
  if (current?.status !== 'approved' || date > today) return shownPlan(current);
  if (current.today?.date === date && !current.days.some((d) => d.date === date)) return { ...current, days: [current.today, ...current.days] };
  return current;
}

/** A dish that no longer fits the user's allergies or diet. Only this may still be changed today. */
const hasAlert = (meal: PlanMealResponse) => Boolean(meal.dietAlert || meal.allergyAlert?.length);
export const isUnfit = (meal: PlanMealResponse): boolean => meal.kind === 'recipe' && hasAlert(meal);

/** A side, such as curd, that no longer fits the user. It can be removed, on today too. A side that fits stays. */
export const isUnfitSide = (meal: PlanMealResponse): boolean => meal.kind === 'side' && meal.foodId !== null && hasAlert(meal);

/**
 * What may change on a day:
 * - all: every meal.
 * - unfit: today, only a dish or side that no longer fits the user.
 * - old: nothing, because the plan was approved before meals could be changed. A new plan is the way.
 * - none: today or a past day of an approved plan.
 */
export type DayRights = 'all' | 'unfit' | 'old' | 'none';

export function dayRights(current: CurrentPlanResponse, date: string, today: string): DayRights {
  if (current.status !== 'approved') return 'all';
  if (date > today) return current.pendingDraft || current.canChange ? 'all' : 'old';
  if (date < today || !current.canChange) return 'none';
  const day = planForDay(current, date, today)?.days.find((d) => d.date === date);
  return day?.meals.some((meal) => isUnfit(meal) || isUnfitSide(meal)) ? 'unfit' : 'none';
}

export interface UnfitDish {
  date: string;
  name: string;
  /** Not safe for an allergy. Else it does not fit the diet. */
  allergy: boolean;
}

/** The dishes from today on that do not fit the user's allergies or diet any more, in the active plan and in the new draft. */
export function unfitDishes(current: CurrentPlanResponse | null | undefined, today: string): UnfitDish[] {
  if (!current) return [];
  const days = [...(current.today ? [current.today] : []), ...current.days, ...(current.pendingDraft?.days ?? [])];
  const found = new Map<string, UnfitDish>();
  for (const day of days.filter((d) => d.date >= today)) {
    for (const meal of day.meals.filter((m) => isUnfit(m) || isUnfitSide(m))) {
      found.set(`${day.date}:${meal.name}`, { date: day.date, name: meal.name, allergy: Boolean(meal.allergyAlert?.length) });
    }
  }
  return [...found.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** POST /plans/:id/approve. Safe to call again. */
export function approvePlan(planId: string): Promise<PlanResponse> {
  return apiRequest(`/plans/${planId}/approve`, planResponseSchema, { method: 'POST', body: {} });
}

export interface SwapRequest {
  date: string;
  slot: MealType;
}

/** One change to a dish. Without recipeId a swap takes the server's best match. */
export type PlanChange =
  | (SwapRequest & { kind: 'swap'; recipeId?: string; portion?: OwnDishPortion })
  | (SwapRequest & { kind: 'add'; recipeId: string; portion?: OwnDishPortion })
  /** An added dish (recipeId), or a side that does not fit the user (foodId). */
  | (SwapRequest & { kind: 'remove'; recipeId?: string; foodId?: string })
  | (SwapRequest & { kind: 'undo'; undoId: string });

const CHANGE_PATH = { swap: 'swap', add: 'dishes', remove: 'dishes/remove', undo: 'undo' } as const;

/** The server saves the change and answers with the whole plan and its grocery total. */
export function sendChange(planId: string, change: PlanChange): Promise<ChangedPlanResponse> {
  const { kind, date, slot } = change;
  const body = change.kind === 'undo' ? { undoId: change.undoId } : { date, slot, ...(change.recipeId ? { recipeId: change.recipeId } : {}), ...(change.kind === 'remove' && change.foodId ? { foodId: change.foodId } : {}), ...(change.kind !== 'remove' && change.portion ? { portion: change.portion } : {}) };
  return apiRequest(`/plans/${planId}/${CHANGE_PATH[kind]}`, changedPlanResponseSchema, { method: 'POST', body });
}

/** GET /plans/:id/dishes for one own dish, with the portion the user picked. */
export function fetchOwnDishInPlan(planId: string, { date, slot }: SwapRequest, change: 'swap' | 'add', recipeId: string, portion: OwnDishPortion): Promise<PlanDishesResponse> {
  return apiRequest(`/plans/${planId}/dishes?change=${change}&date=${date}&slot=${slot}&recipeId=${recipeId}&portion=${portion}`, planDishesResponseSchema);
}

/** GET /plans/:id/dishes: what may go in this meal, with the day before and after. */
export function fetchDishes(planId: string, { date, slot }: SwapRequest, change: 'swap' | 'add', search: string): Promise<PlanDishesResponse> {
  const q = search ? `&q=${encodeURIComponent(search)}` : '';
  return apiRequest(`/plans/${planId}/dishes?change=${change}&date=${date}&slot=${slot}${q}`, planDishesResponseSchema);
}

/** The dish a slot shows: the planned dish, not a protein side or a dish the user added. */
export function mainMeal(meals: PlanMealResponse[]): PlanMealResponse | undefined {
  return meals.find((meal) => meal.kind !== 'side' && !meal.isAdded) ?? meals.find((meal) => !meal.isAdded);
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

/** All dishes of one day (or of the week), to see if a change reached the server. */
export function mealsKey(plan: PlanResponse | null | undefined, date?: string): string {
  const days = plan?.days.filter((d) => !date || d.date === date) ?? [];
  return days.flatMap((d) => d.meals.map((m) => `${m.slot}:${mealKey(m)}:${m.portion}`)).join('|');
}

export type ChangeOutcome =
  | { changed: true; answer: ChangedPlanResponse }
  /** The reloaded plan showed the day had already changed, so nothing was sent. */
  | { changed: false; plan: CurrentPlanResponse | null };

/**
 * Sends one change. With `recheck` (after an offline, timeout or server error) the current plan is loaded first: the
 * first try may have reached the server even though its answer was lost. If the day is not as the user saw it, that plan
 * is shown and nothing is sent again.
 */
export async function changePlanSafely(shown: PlanResponse, change: PlanChange, recheck: boolean, today: string): Promise<ChangeOutcome> {
  if (recheck) {
    const current = await fetchCurrentPlan();
    const fresh = planForDay(current, change.date, today);
    if (fresh?.id !== shown.id || mealsKey(fresh, change.date) !== mealsKey(shown, change.date)) return { changed: false, plan: current };
  }
  return { changed: true, answer: await sendChange(shown.id, change) };
}

/**
 * What a failed change does:
 * - retry: offline, timeout, server fault or too many requests. The old dish stays, and "Try again" is offered (it reloads the plan first).
 * - final: the same answer would come again (no other recipe, a blocked dish). Only a message.
 * - reload: the plan changed or can no longer be changed. A message shows, and the plan is loaded again.
 * - redirect: the user belongs on another screen (doctor message, About you).
 */
export type SwapErrorKind = 'retry' | 'final' | 'reload' | 'redirect';

const RELOAD_CODES = new Set(['PLAN_CHANGED', 'PLAN_OUTDATED', 'PLAN_EXPIRED', 'PLAN_APPROVED', 'PLAN_REPLACED', 'PLAN_TOO_OLD', 'NOT_FOUND', 'MEAL_NOT_FOUND', 'DAY_LOCKED', 'SIDE_FITS', 'UNDO_GONE', 'UNDO_NOT_SAFE']);

export function swapErrorKind(err: unknown): SwapErrorKind {
  if (!(err instanceof ApiError)) return 'retry';
  if (redirectForPlanError(err, 'swap')) return 'redirect';
  if (RELOAD_CODES.has(err.code)) return 'reload';
  return err.status >= 500 || err.status === 429 ? 'retry' : 'final';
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
  PLAN_TOO_OLD: {
    title: 'Make a new plan to change meals',
    message: 'This plan was approved before meals could be changed. It stays as it is until you approve a new one.',
    fix: 'rebuild',
  },
  PROFILE_UNREADABLE: {
    title: "We can't open your answers",
    message: 'Something is wrong on our side. Nothing was changed. Please try again.',
    fix: 'retry',
  },
  PLANNER_BUSY: {
    title: 'Many people are making a plan',
    message: 'Please try again in a minute. Your answers are saved.',
    fix: 'retry',
  },
  PLANNER_FAILED: {
    title: "We couldn't make your week",
    message: 'Something went wrong on our side. Nothing was changed. Please try again.',
    fix: 'retry',
  },
  PLANNER_TIMEOUT: {
    title: 'This took too long',
    message: 'We stopped making your week, and nothing was changed. Please try again.',
    fix: 'retry',
  },
  PLAN_RUNNING: {
    title: 'We are still making your other plan',
    message: 'Please wait a moment, then try again.',
    fix: 'retry',
  },
  ANSWERS_CHANGED: {
    title: 'Something changed while we made your week',
    message: 'Your answers, food at home or plan changed, so we saved nothing. Try again to use the new ones.',
    fix: 'retry',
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
  WEIGHT_LOSS_PAUSED: {
    title: 'We paused weight-loss plans',
    message: 'Your weight is already on the low side, so losing more may not be good for you. Choose "Eat healthy" as your goal, or talk to a doctor.',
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
    message: 'We loaded your latest plan. You can change meals from tomorrow on.',
    fix: 'retry',
  },
  NOT_FOUND: { title: 'This plan was replaced', message: 'We loaded your current plan.', fix: 'retry' },
  DISH_BLOCKED: { title: 'You cannot choose this dish', message: 'It does not fit your allergies, your diet or what you avoid.', fix: 'retry' },
  DISH_IN_MEAL: { title: 'Already in this meal', message: 'Please choose another dish.', fix: 'retry' },
  MEAL_FULL: { title: 'This meal is full', message: 'You can add 2 dishes to a meal. Remove one first.', fix: 'retry' },
  DAY_LOCKED: { title: 'This day cannot be changed', message: 'It stays as it is in your approved plan.', fix: 'retry' },
  SIDE_FITS: { title: 'This side fits you', message: 'It stays in your plan. We loaded your latest plan.', fix: 'retry' },
  ORDER_IN_PROGRESS: {
    title: 'Your grocery order is not finished',
    message: 'Your meals stay the same for now. Finish or cancel the order, then change the meal.',
    fix: 'retry',
  },
  UNDO_GONE: { title: 'This change can no longer be undone', message: 'We loaded your latest plan.', fix: 'retry' },
  UNDO_NOT_SAFE: {
    title: 'We kept the new dish',
    message: 'The dish before it no longer fits your allergies or food choices.',
    fix: 'retry',
  },
  MEAL_NOT_FOUND: { title: 'This meal is no longer in your plan', message: 'We loaded your latest plan.', fix: 'retry' },
};

const FALLBACK_TITLE: Record<PlanAction, string> = {
  load: "We couldn't load your plan",
  build: "We couldn't build your plan",
  approve: "We couldn't approve your plan",
  swap: "We couldn't change this meal",
};

/** A clear title, message and next step for every failure. */
export function describePlanError(err: unknown, action: PlanAction): PlanProblem {
  if (err instanceof NetworkError) {
    return { title: "Can't reach Eat2Goal", message: err.message, offline: true, fix: 'retry' };
  }
  const wait = waitProblem(err);
  if (wait) return { ...wait, offline: false, fix: 'retry' };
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
