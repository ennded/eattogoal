import { mealSplit } from '../nutrition/mealSplit.js';
import type { MacroTargets } from '../nutrition/schema.js';
import type { MealType } from '../schemas/enums.js';
import type { PlanDayMiss } from './responses.js';

interface CheckedDay {
  meals: { slot: MealType; isTreat: boolean }[];
  totals: { kcal: number; protein: number; costInr: number };
  /** The rules checkPlan reported for this day. */
  failedRules: string[];
}

/**
 * The targets a change makes worse: missed now and not before, or missed by more. A dish that brings the day closer to its
 * targets has none, also when the day still misses one.
 */
export function worseMisses(before: CheckedDay, after: CheckedDay, targets?: MacroTargets): PlanDayMiss[] {
  const old = dayMisses(before, targets);
  return dayMisses(after, targets).filter((miss) => {
    const was = old.find((m) => m.rule === miss.rule && m.direction === miss.direction);
    return !was || (miss.amount ?? 0) > (was.amount ?? 0);
  });
}

const gap = (value: number, target: number) => ({
  direction: value < target ? ('low' as const) : ('high' as const),
  amount: Math.max(1, Math.round(Math.abs(target - value))),
});

/**
 * Why a day misses its targets, with the size of the gap. `targets` are the ones the plan was built with. The share of a
 * treat meal is taken out first, as the planner does. Without targets (old plans) only the rule is known.
 */
export function dayMisses(day: CheckedDay, targets?: MacroTargets): PlanDayMiss[] {
  const split = targets && mealSplit(targets);
  const treats = day.meals.filter((meal) => meal.isTreat);
  const share = (key: 'calories' | 'protein') => treats.reduce((sum, meal) => sum + (split?.[meal.slot][key] ?? 0), 0);
  return day.failedRules.flatMap((rule): PlanDayMiss[] => {
    switch (rule) {
      case 'protein':
        return [{ rule, ...(targets ? gap(day.totals.protein, targets.protein - share('protein')) : {}) }];
      case 'calories':
      case 'floor':
        return [{ rule: 'calories', ...(targets ? gap(day.totals.kcal, targets.calories - share('calories')) : {}) }];
      case 'fat':
      case 'budget':
        return [{ rule }];
      default:
        return [{ rule: 'other' }];
    }
  }).filter((miss, i, all) => all.findIndex((other) => other.rule === miss.rule) === i);
}
