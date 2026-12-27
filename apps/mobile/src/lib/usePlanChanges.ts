import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { leaveOutText, type CurrentPlanResponse, type MealType, type PlanMealResponse, type PlanResponse } from '@eat2goal/shared';
import { ApiError, NetworkError } from './api';
import {
  changePlanSafely,
  describePlanError,
  findMainMeal,
  shownPlan,
  swapErrorKind,
  withPlan,
  type PlanChange,
  type PlanProblem,
  type SwapErrorKind,
} from './planService';
import { useAuthStore } from '../stores/authStore';

/** Undo is offered for this long. */
export const UNDO_MS = 6000;

/** The meal the dish list is open for. */
export interface DishTarget {
  date: string;
  slot: MealType;
  change: 'swap' | 'add';
}

interface Note {
  message: string;
  problem?: boolean;
  /** null: stays until the user does something. */
  durationMs?: number | null;
  action?: 'undo' | 'retry' | 'options';
}

interface Sent {
  plan: PlanResponse;
  change: PlanChange;
  /** The dish that stays when this fails. */
  keeps: string | undefined;
  recheck: boolean;
}

/** What to say when a change was not saved. The plan on screen was not touched. */
function keptText(err: unknown, keeps: string | undefined): string {
  const why = err instanceof NetworkError ? "Can't reach Eat2Goal, so this was not saved." : "We couldn't save this.";
  return `${why} ${keeps ? `${keeps} stays in your plan.` : 'Your plan stays the same.'}`;
}

/**
 * Swap, add, remove and undo on a draft, for the Plan tab and the final list. A dish changes on screen only when the server
 * has saved it, so a failure leaves the old dish where it was. The plan and its grocery total come in one answer.
 */
export function usePlanChanges(plan: PlanResponse | null | undefined, reload: () => void) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id);
  const [target, setTarget] = useState<DishTarget | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  /** A failure that changed the plan under us. Shown above the plan, which is loaded again. */
  const [notice, setNotice] = useState<PlanProblem | null>(null);
  const [undoRef, setUndoRef] = useState<{ undoId: string; date: string; slot: MealType } | null>(null);
  // Set before mutate, so a second tap in the same frame sends nothing.
  const lock = useRef(false);

  const mutation = useMutation({
    mutationFn: ({ plan: shown, change, recheck }: Sent) => changePlanSafely(shown, change, recheck),
    onSuccess: (outcome, { change }) => {
      const planKey = ['plan', userId];
      setTarget(null);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      if (!outcome.changed) {
        queryClient.setQueryData(planKey, outcome.plan);
        void queryClient.invalidateQueries({ queryKey: ['grocery', userId] });
        const fresh = shownPlan(outcome.plan);
        const now = change.kind === 'swap' && fresh ? findMainMeal(fresh, change) : undefined;
        setUndoRef(null);
        setNote({ message: now ? `This meal was already swapped to ${now.name}` : 'Your plan was already updated' });
        return;
      }
      const { undoId, groceryPreview, ...next } = outcome.answer;
      queryClient.setQueryData<CurrentPlanResponse | null>(planKey, (now) => withPlan(now, next));
      queryClient.setQueryData(['grocery', userId, 'preview', next.id], groceryPreview);
      setUndoRef(undoId ? { undoId, date: change.date, slot: change.slot } : null);
      const dish = change.kind === 'swap' ? findMainMeal(next, change) : undefined;
      const added = change.kind === 'add' ? next.days.find((d) => d.date === change.date)?.meals.find((m) => m.isAdded && m.slot === change.slot && m.recipeId === change.recipeId) : undefined;
      const leaveOut = (dish ?? added)?.leaveOut;
      const said = { swap: dish ? `Meal swapped to ${dish.name}` : 'Meal swapped', add: added ? `${added.name} added` : 'Dish added', remove: 'Dish removed', undo: 'Change undone' }[change.kind];
      setNote({
        message: `${said}${leaveOut?.length ? `. ${leaveOutText(leaveOut)}` : ''}`,
        ...(undoId ? { action: 'undo' as const, durationMs: UNDO_MS } : {}),
      });
    },
    onError: (err, { change, keeps }) => {
      const kind = swapErrorKind(err);
      if (kind === 'reload') {
        setTarget(null);
        setNote(null);
        setNotice(describePlanError(err, 'swap'));
        reload();
      } else if (kind === 'redirect') {
        setTarget(null);
      } else if (!target) {
        // From one tap on a card. In the dish list the message is shown there.
        const noOther = err instanceof ApiError && err.code === 'NO_ALTERNATIVE';
        const { title, message } = describePlanError(err, 'swap');
        setNote({
          message: kind === 'retry' ? keptText(err, keeps) : noOther ? `${title}. ${keeps ? `${keeps} stays in your plan.` : ''}`.trim() : message,
          problem: true,
          durationMs: null,
          ...(kind === 'retry' ? { action: 'retry' as const } : noOther && change.kind === 'swap' ? { action: 'options' as const } : {}),
        });
      }
    },
    onSettled: () => {
      lock.current = false;
    },
  });

  const send = (change: PlanChange, keeps: string | undefined, recheck = false) => {
    if (!plan || lock.current) return;
    lock.current = true;
    setNote(null);
    setNotice(null);
    mutation.mutate({ plan, change, keeps, recheck });
  };
  const retry = () => {
    const last = mutation.variables;
    if (last) send(last.change, last.keeps, true);
  };
  const openDishes = (next: DishTarget) => {
    if (lock.current) return;
    mutation.reset();
    setNote(null);
    setNotice(null);
    setTarget(next);
  };

  // The handlers below never change, so a card is drawn again only when its own day changes.
  const latest = useRef({ send, openDishes });
  useEffect(() => {
    latest.current = { send, openDishes };
  });
  const swap = useCallback((date: string, slot: MealType, meal: PlanMealResponse) => latest.current.send({ kind: 'swap', date, slot }, meal.name), []);
  const remove = useCallback(
    (date: string, slot: MealType, meal: PlanMealResponse) => latest.current.send({ kind: 'remove', date, slot, recipeId: meal.recipeId! }, meal.name),
    [],
  );
  const openOptions = useCallback((date: string, slot: MealType) => latest.current.openDishes({ date, slot, change: 'swap' }), []);
  const openAdd = useCallback((date: string, slot: MealType) => latest.current.openDishes({ date, slot, change: 'add' }), []);
  const hideNote = useCallback(() => setNote(null), []);

  const failed = mutation.variables?.change;
  const actions = {
    undo: { label: 'Undo', onPress: () => undoRef && send({ kind: 'undo', ...undoRef }, undefined) },
    retry: { label: 'Try again', onPress: retry },
    options: { label: 'See options', onPress: () => failed && openDishes({ date: failed.date, slot: failed.slot, change: 'swap' }) },
  };
  const errorKind: SwapErrorKind | null = target && mutation.error ? swapErrorKind(mutation.error) : null;

  return {
    pending: mutation.isPending,
    /** "date:slot" of the meal that is changing. */
    changing: mutation.isPending && failed ? `${failed.date}:${failed.slot}` : null,
    error: mutation.error,
    notice,
    /** Clears the messages, before another action of the screen. */
    clear: () => {
      setNote(null);
      setNotice(null);
    },
    swap,
    remove,
    openOptions,
    openAdd,
    toast: note ? { message: note.message, problem: note.problem, durationMs: note.durationMs, action: note.action ? actions[note.action] : undefined, onHide: hideNote } : null,
    sheet: target
      ? {
          target,
          pending: mutation.isPending,
          problem: mutation.error && (errorKind === 'retry' || errorKind === 'final') ? { ...describePlanError(mutation.error, 'swap'), ...(errorKind === 'retry' ? { title: 'Not saved', message: keptText(mutation.error, undefined) } : {}) } : null,
          canRetry: errorKind === 'retry',
          choose: (recipeId: string) => {
            const last = mutation.variables?.change;
            const again = errorKind === 'retry' && last !== undefined && last.kind !== 'undo' && last.recipeId === recipeId;
            send({ kind: target.change, date: target.date, slot: target.slot, recipeId }, undefined, again);
          },
          clearProblem: () => mutation.reset(),
          close: () => {
            if (!mutation.isPending) setTarget(null);
          },
        }
      : null,
  };
}

export type DishSheetState = NonNullable<ReturnType<typeof usePlanChanges>['sheet']>;
