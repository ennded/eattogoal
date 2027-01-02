import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { leaveOutText, type ChangedPlanResponse, type CurrentPlanResponse, type MealType, type OwnDishPortion, type PlanMealResponse, type PlanResponse } from '@eat2goal/shared';
import { ApiError, NetworkError, waitProblem } from './api';
import { belowTargetText } from './planAdvice';
import { formatRs } from './budgetRules';
import { fetchGroceryList, formatGrams, overBudgetInr } from './groceryService';
import { indiaToday } from './planDates';
import {
  changePlanSafely,
  describePlanError,
  findMainMeal,
  planForDay,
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
  /** An own dish that is picked already. Missing: the list of dishes opens. */
  recipeId?: string;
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

/** What to buy after one change of an approved plan. Undo takes its entry out again. */
interface Extra {
  planId: string;
  undoId?: string;
  items: NonNullable<ChangedPlanResponse['alsoBuy']>;
}

/** What waits for a yes, because groceries for this plan were already ordered. */
type Asked = { swap: PlanChange; keeps: string | undefined } | { dishes: DishTarget };

/** "Also buy: Paneer 200 g and 2 more". */
function alsoBuyText(items: Extra['items']): string {
  const [first] = items;
  if (!first) return '';
  return `. Also buy: ${first.name} ${formatGrams(first.grams)}${items.length > 1 ? ` and ${items.length - 1} more` : ''}`;
}

/** A swap takes the added fruit of the day out when no dish fits with it. Undo brings it back. */
function fruitText(before: PlanResponse, after: PlanResponse, date: string): string {
  const added = (plan: PlanResponse) => plan.days.find((d) => d.date === date)?.meals.filter((m) => m.isAdded) ?? [];
  const left = new Set(added(after).map((m) => m.recipeId));
  const gone = added(before).filter((m) => !left.has(m.recipeId)).map((m) => m.name);
  return gone.length > 0 ? `. ${gone.join(' and ')} removed so the meal fits` : '';
}

/** What to say when a change was not saved. The plan on screen was not touched. */
function keptText(err: unknown, keeps: string | undefined): string {
  const wait = waitProblem(err);
  const why = wait
    ? `${wait.title}. This was not saved.`
    : err instanceof NetworkError ? "Can't reach Eat2Goal, so this was not saved." : "We couldn't save this.";
  return `${why} ${keeps ? `${keeps} stays in your plan.` : 'Your plan stays the same.'}`;
}

/**
 * Swap, add, remove and undo, for the Plan tab and the final list. A dish changes on screen only when the server
 * has saved it, so a failure leaves the old dish where it was. The plan and its grocery total come in one answer.
 */
export function usePlanChanges(current: CurrentPlanResponse | null | undefined, reload: () => void) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id);
  const [target, setTarget] = useState<DishTarget | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  /** A failure that changed the plan under us. Shown above the plan, which is loaded again. */
  const [notice, setNotice] = useState<PlanProblem | null>(null);
  const [undoRef, setUndoRef] = useState<{ undoId: string; date: string; slot: MealType } | null>(null);
  const [extras, setExtras] = useState<Extra[]>([]);
  const [asked, setAsked] = useState<Asked | null>(null);
  /** The plan the user said yes for. Asked once for each plan. */
  const agreed = useRef<string | null>(null);
  // Set before mutate, so a second tap in the same frame sends nothing.
  const lock = useRef(false);

  const mutation = useMutation({
    mutationFn: ({ plan: shown, change, recheck }: Sent) => changePlanSafely(shown, change, recheck, indiaToday()),
    onSuccess: (outcome, { plan: sentPlan, change }) => {
      const approved = sentPlan.status === 'approved';
      const planKey = ['plan', userId];
      setTarget(null);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      if (!outcome.changed) {
        queryClient.setQueryData(planKey, outcome.plan);
        void queryClient.invalidateQueries({ queryKey: ['grocery', userId] });
        const fresh = planForDay(outcome.plan, change.date, indiaToday());
        const now = change.kind === 'swap' && fresh ? findMainMeal(fresh, change) : undefined;
        setUndoRef(null);
        // The answer with "Also buy" was lost, so the list itself has to say it.
        setNote({ message: `${now ? `This meal was already swapped to ${now.name}` : 'Your plan was already updated'}${approved ? '. Please check your grocery list.' : ''}` });
        return;
      }
      const { undoId, groceryPreview, groceryList, alsoBuy = [], ...changed } = outcome.answer;
      const over = overBudgetInr(groceryPreview.totalCostInr, groceryPreview.budgetInr);
      const overText = over > 0 ? `Your groceries are now about ${formatRs(over)} over your weekly budget.` : '';
      queryClient.setQueryData<CurrentPlanResponse | null>(planKey, (now) => withPlan(now, changed));
      const next = planForDay(changed, change.date, indiaToday()) ?? changed;
      if (groceryList) {
        queryClient.setQueryData(['grocery', userId, changed.id], groceryList);
        setExtras((list) => [
          ...list.filter((e) => e.planId === changed.id && !(change.kind === 'undo' && e.undoId === change.undoId)),
          ...(alsoBuy.length > 0 ? [{ planId: changed.id, undoId, items: alsoBuy }] : []),
        ]);
        // A draft that waits shows today too, and counts its food.
        if (current?.pendingDraft) {
          void queryClient.invalidateQueries({ queryKey: planKey });
          void queryClient.invalidateQueries({ queryKey: ['grocery', userId, 'preview'] });
        }
      } else {
        queryClient.setQueryData(['grocery', userId, 'preview', changed.id], groceryPreview);
      }
      setUndoRef(undoId ? { undoId, date: change.date, slot: change.slot } : null);
      const dish = change.kind === 'swap' ? findMainMeal(next, change) : undefined;
      const added = change.kind === 'add' ? next.days.find((d) => d.date === change.date)?.meals.find((m) => m.isAdded && m.slot === change.slot && m.recipeId === change.recipeId) : undefined;
      const leaveOut = (dish ?? added)?.leaveOut;
      const said = { swap: dish ? `Meal swapped to ${dish.name}` : 'Meal swapped', add: added ? `${added.name} added` : 'Dish added', remove: 'Dish removed', undo: 'Change undone' }[change.kind];
      if (change.kind === 'remove' && change.foodId) {
        const side = sentPlan.days.find((d) => d.date === change.date)?.meals.find((m) => m.foodId === change.foodId);
        const day = next.days.find((d) => d.date === change.date);
        const low = day && belowTargetText(day, indiaToday());
        // An approved plan takes no new dish today.
        const canAdd = !approved || change.date > indiaToday();
        setNote({ message: `${side?.name ?? 'Side'} removed.${low ? ` ${low}${canAdd ? ' You can add a dish if you like.' : ''}` : ''}${overText ? ` ${overText}` : ''}`, durationMs: UNDO_MS });
        return;
      }
      setNote({
        message: `${said}${change.kind === 'swap' ? fruitText(sentPlan, next, change.date) : ''}${leaveOut?.length ? `. ${leaveOutText(leaveOut)}` : ''}${alsoBuyText(alsoBuy)}${overText ? `. ${overText}` : ''}`,
        ...(undoId ? { action: 'undo' as const } : {}),
        ...(undoId || overText || alsoBuy.length > 0 ? { durationMs: UNDO_MS } : {}),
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
    const plan = planForDay(current, change.date, indiaToday());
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

  /** Groceries were ordered: a change of the approved plan asks first. */
  const askFirst = (date: string, wanted: Asked): boolean => {
    const plan = planForDay(current, date, indiaToday());
    if (!current?.groceryOrder || plan?.status !== 'approved' || agreed.current === plan.id || lock.current) return false;
    setNote(null);
    setAsked(wanted);
    return true;
  };
  const start = (change: PlanChange, keeps: string | undefined) => {
    if (!askFirst(change.date, { swap: change, keeps })) send(change, keeps);
  };
  const startDishes = (next: DishTarget) => {
    if (!askFirst(next.date, { dishes: next })) openDishes(next);
  };

  // The handlers below never change, so a card is drawn again only when its own day changes.
  const latest = useRef({ start, startDishes });
  useEffect(() => {
    latest.current = { start, startDishes };
  });
  const swap = useCallback((date: string, slot: MealType, meal: PlanMealResponse) => latest.current.start({ kind: 'swap', date, slot }, meal.name), []);
  const remove = useCallback(
    (date: string, slot: MealType, meal: PlanMealResponse) => 
      meal.kind === 'side'
        ? latest.current.start({ kind: 'remove', date, slot, foodId: meal.foodId! }, undefined)
        : latest.current.start({ kind: 'remove', date, slot, recipeId: meal.recipeId! }, meal.name),
    [],
  );
  const openOptions = useCallback((date: string, slot: MealType) => latest.current.startDishes({ date, slot, change: 'swap' }), []);
  const openAdd = useCallback((date: string, slot: MealType) => latest.current.startDishes({ date, slot, change: 'add' }), []);
  const openDish = useCallback((next: DishTarget & { recipeId: string }) => latest.current.startDishes(next), []);
  const hideNote = useCallback(() => setNote(null), []);

  // The newest list decides: a food that a later change took out, or that is at home now, is not named any more.
  const mine = extras.filter((e) => e.planId === current?.id);
  const list = useQuery({
    queryKey: ['grocery', userId, current?.id],
    queryFn: () => fetchGroceryList(current!.id),
    enabled: false,
  });
  const extraGrams = new Map<string, number>();
  for (const { foodId, grams } of mine.flatMap((e) => e.items)) extraGrams.set(foodId, (extraGrams.get(foodId) ?? 0) + grams);
  const alsoBuy = (mine.length > 0 ? (list.data?.items ?? []) : []).flatMap(({ foodId, name, toBuyGrams }) => {
    const grams = Math.min(extraGrams.get(foodId) ?? 0, toBuyGrams);
    return grams > 0 ? [{ foodId, name, grams }] : [];
  });

  const targetPlan = target && planForDay(current, target.date, indiaToday());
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
    /** Everything to buy because of changes of the approved plan, until the user hides it. */
    alsoBuy,
    hideAlsoBuy: () => setExtras([]),
    /** Groceries were ordered already: ask before the first change. */
    orderAsk:
      asked && current?.groceryOrder
        ? {
            order: current.groceryOrder,
            confirm: () => {
              agreed.current = current.id;
              setAsked(null);
              if ('dishes' in asked) openDishes(asked.dishes);
              else send(asked.swap, asked.keeps);
            },
            cancel: () => setAsked(null),
          }
        : null,
    /** Clears the messages, before another action of the screen. */
    clear: () => {
      setNote(null);
      setNotice(null);
    },
    swap,
    remove,
    openOptions,
    openAdd,
    openDish,
    toast: note ? { message: note.message, problem: note.problem, durationMs: note.durationMs, action: note.action ? actions[note.action] : undefined, onHide: hideNote } : null,
    sheet: target && targetPlan
      ? {
          target,
          plan: targetPlan,
          pending: mutation.isPending,
          problem: mutation.error && (errorKind === 'retry' || errorKind === 'final') ? { ...describePlanError(mutation.error, 'swap'), ...(errorKind === 'retry' ? { title: waitProblem(mutation.error)?.title ?? 'Not saved', message: waitProblem(mutation.error)?.message ?? keptText(mutation.error, undefined) } : {}) } : null,
          canRetry: errorKind === 'retry',
          choose: (recipeId: string, portion?: OwnDishPortion) => {
            const last = mutation.variables?.change;
            const again = errorKind === 'retry' && last !== undefined && last.kind !== 'undo' && last.recipeId === recipeId;
            send({ kind: target.change, date: target.date, slot: target.slot, recipeId, ...(portion ? { portion } : {}) }, undefined, again);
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
