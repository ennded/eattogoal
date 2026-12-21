import { planResponseSchema, targetsResponseSchema, type PlanResponse, type TargetsResponse } from '@eat2goal/shared';
import { ApiError, NetworkError, apiRequest } from './api';

/** GET /plans/current. Returns null when there is no plan yet (the API answers 404 NO_PLAN). */
export async function fetchCurrentPlan(): Promise<PlanResponse | null> {
  try {
    return await apiRequest('/plans/current', planResponseSchema);
  } catch (err) {
    if (err instanceof ApiError && err.code === 'NO_PLAN') return null;
    throw err;
  }
}

/** POST /plans: builds a draft that starts today. */
export function buildPlan(): Promise<PlanResponse> {
  return apiRequest('/plans', planResponseSchema, { method: 'POST', body: {} });
}

/** POST /plans/:id/approve. Safe to call again. */
export function approvePlan(planId: string): Promise<PlanResponse> {
  return apiRequest(`/plans/${planId}/approve`, planResponseSchema, { method: 'POST', body: {} });
}

/** GET /profile/targets: the daily numbers the plan is compared to. */
export function fetchTargets(): Promise<TargetsResponse> {
  return apiRequest('/profile/targets', targetsResponseSchema);
}

/** An answer in the 400s will be the same the second time, so only other failures are tried once more. */
export function shouldRetry(failureCount: number, err: Error): boolean {
  return failureCount < 1 && !(err instanceof ApiError && err.status < 500);
}

export type PlanAction = 'load' | 'build' | 'approve';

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
  NO_RECIPES: {
    title: 'No meals fit your choices yet',
    message: 'We could not find recipes that fit your diet, allergies and dislikes.',
    fix: 'retry',
  },
  NOT_FOUND: {
    title: 'We could not find this plan',
    message: 'It may have been replaced. Reload to see your current plan.',
    fix: 'reload',
  },
};

const FALLBACK_TITLE: Record<PlanAction, string> = {
  load: "We couldn't load your plan",
  build: "We couldn't build your plan",
  approve: "We couldn't approve your plan",
};

/** A clear title, message and next step for every failure. */
export function describePlanError(err: unknown, action: PlanAction): PlanProblem {
  if (err instanceof NetworkError) {
    return { title: "Can't reach Eat2Goal", message: err.message, offline: true, fix: 'retry' };
  }
  const known = err instanceof ApiError ? KNOWN_PROBLEMS[err.code] : undefined;
  if (known) return { ...known, offline: false };
  // Messages in the 400s are written for the user. A server fault gets our own text.
  const message =
    err instanceof ApiError && err.status >= 400 && err.status < 500
      ? err.message
      : 'Something went wrong on our side. Your answers are saved, so nothing is lost.';
  return { title: FALLBACK_TITLE[action], message, offline: false, fix: 'retry' };
}
