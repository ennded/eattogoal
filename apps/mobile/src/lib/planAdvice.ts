import {
  BUDGET_WARNING,
  CALORIE_CHANGE_STEP,
  caloriesNeedNewPlan,
  isNumberWarning,
  type MacroTargets,
  type PlanDayMiss,
  type PlanDish,
  type PlanDayResponse,
  type PlanResponse,
  type TargetsResponse,
} from '@eat2goal/shared';
import { formatNumber } from './format';
import { WEEKDAY_LONG } from './planDates';

// Plain words for the numbers the API sends. Nothing about the plan is calculated or decided here.

/** The most extra calories we suggest at once. */
const SUGGESTED_KCAL = 100;

/** Protein moves with the weight. Less than this much (in grams) is no reason for a new plan. */
const NEW_PLAN_PROTEIN_CHANGE = 10;

/**
 * The plan was built with other calories, protein or budget than the user has now. Small changes, as after a weigh-in, do
 * not count: the plan still fits. Many small ones do, because this compares with the plan. Never for old plans, which did
 * not save their numbers.
 */
export function numbersChanged(plan: PlanResponse, targets: MacroTargets | undefined, budgetInr: number | null | undefined): boolean {
  const { builtWith } = plan;
  if (!builtWith) return false;
  const targetsChanged = targets !== undefined && (caloriesNeedNewPlan(builtWith.calories, targets.calories) || Math.abs(targets.protein - builtWith.protein) >= NEW_PLAN_PROTEIN_CHANGE);
  return targetsChanged || (budgetInr != null && budgetInr !== builtWith.weeklyBudgetInr);
}

export function missText({ rule, direction, amount }: PlanDayMiss): string {
  switch (rule) {
    case 'protein':
      return amount !== undefined && direction === 'low' ? `is ${formatNumber(amount)} g short on protein` : 'is short on protein';
    case 'calories':
      return amount !== undefined ? `is ${formatNumber(amount)} kcal ${direction === 'low' ? 'under' : 'over'} your target` : 'is off your calorie target';
    case 'fat':
      return 'is outside the healthy range for fat';
    case 'budget':
      return "costs more than a day's share of your budget";
    default:
      return 'does not fully meet your targets';
  }
}

/** "Today is 11 g short on protein." Only for too few calories or too little protein. Null when there is enough. */
export function belowTargetText(day: PlanDayResponse, today: string): string | null {
  const low = (day.misses ?? []).filter((m) => (m.rule === 'protein' && m.direction !== 'high') || (m.rule === 'calories' && m.direction === 'low'));
  if (low.length === 0) return null;
  return `${day.date === today ? 'Today' : WEEKDAY_LONG[day.weekday]} ${low.map(missText).join(', and ')}.`;
}

/** Why a dish goes against the goal, one sentence each. Empty: it does not. The dish may still be chosen. */
export function dishWarnings({ misses, belowFloor, tooMuchSoya }: PlanDish, weekday: number): string[] {
  const day = WEEKDAY_LONG[weekday];
  return [
    ...(belowFloor ? [`With this dish, ${day} is below the lowest calories we advise for you.`] : []),
    ...(misses.length > 0 ? [`With this dish, ${day} ${misses.map(missText).join(', and ')}.`] : []),
    ...(tooMuchSoya ? ['This is more soya than we suggest.'] : []),
  ];
}

export interface PlanAdvice {
  /** One sentence for each day that misses a target. */
  days: string[];
  suggestion: string;
  /** The suggestion is to change the calories. */
  changeCalories: boolean;
}

const canSwapOn = (day: PlanDayResponse) => day.meals.some((meal) => meal.kind === 'recipe');

/** Which days miss a target, and what the user can do about it. Null when every day is fine. */
export function planAdvice(
  plan: PlanResponse,
  targets: TargetsResponse | undefined,
  changed: boolean,
  /** Today in India. Days that are over cannot be changed, so they are left out. */
  today: string,
): PlanAdvice | null {
  const missed = plan.days.filter((day) => day.date >= today && (day.misses?.length ?? 0) > 0);
  if (missed.length === 0) return null;
  const days = missed.map((day) => `${WEEKDAY_LONG[day.weekday]} ${day.misses!.map(missText).join(', and ')}.`);
  const advice = (suggestion: string, changeCalories = false): PlanAdvice => ({ days, suggestion, changeCalories });

  if (changed) return advice('Make a new plan to use your new numbers.');
  const rules = new Set(missed.flatMap((day) => day.misses!.map((miss) => miss.rule)));
  const range = targets?.calorieRange;
  const room = range ? Math.floor((range.max - targets.targets.calories) / CALORIE_CHANGE_STEP) * CALORIE_CHANGE_STEP : 0;
  if (rules.has('protein') && room > 0) {
    return advice(`Try about ${Math.min(SUGGESTED_KCAL, room)} more calories a day. It leaves more room for protein.`, true);
  }
  if (rules.size === 1 && rules.has('budget')) return advice('Try a cheaper plan, or change your budget.');
  if (plan.status === 'draft' && missed.some(canSwapOn)) return advice(`Try swapping a meal on ${missed.length === 1 ? 'that day' : 'those days'}.`);
  return advice('There is no better option right now.');
}

/** The plan's own notes, without the ones that the budget card and the day advice already say. */
export function otherWarnings(plan: PlanResponse): string[] {
  if (!plan.builtWith) return plan.warnings;
  return plan.warnings.filter((warning) => warning === BUDGET_WARNING || !isNumberWarning(warning));
}
