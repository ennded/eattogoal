import { useRef } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { PlanResponse } from '@eat2goal/shared';
import { ApiError, NetworkError } from './api';
import { buildPlan, fetchCurrentPlan, shownPlan, type BuildOptions } from './planService';

/** No answer, or one that is not from our API (a server in between gave up): the plan may be saved all the same. */
const isLost = (err: unknown) => err instanceof NetworkError || (err instanceof ApiError && err.code === 'UNKNOWN_ERROR');

/**
 * Makes a new plan. When the answer of the last try was lost, "Try again" first looks if that plan is there, so no second
 * one is made. `shown`: the plan on screen.
 */
export function useBuildPlan(shown: PlanResponse | null | undefined, options: BuildOptions, onSuccess: (plan: PlanResponse) => void) {
  /** The plan that was on screen when an answer was lost. */
  const lost = useRef<{ shownId: string | undefined } | null>(null);
  return useMutation({
    mutationFn: async () => {
      const before = lost.current ?? { shownId: shown?.id };
      if (lost.current) {
        const now = shownPlan(await fetchCurrentPlan());
        lost.current = null;
        if (now?.status === 'draft' && now.id !== before.shownId) return now;
      }
      try {
        return await buildPlan(options);
      } catch (err) {
        if (isLost(err)) lost.current = before;
        throw err;
      }
    },
    onSuccess,
  });
}
