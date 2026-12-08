import type { MainGoal, Sex, CalorieTarget } from './schema.js';
import {
  GOAL_ADJUSTMENT_PERCENT,
  GOAL_ADJUSTMENT_CAP_KCAL,
  GOAL_CALORIE_ROUNDING,
  CALORIE_FLOOR,
} from './constants.js';

/** Daily calorie target for a goal, rounded to the nearest 10 and never below the sex floor. */
export function goalCalories(tdeeValue: number, mainGoal: MainGoal, sex: Sex): CalorieTarget {
  const rawAdjustment = tdeeValue * GOAL_ADJUSTMENT_PERCENT[mainGoal];
  const cap = GOAL_ADJUSTMENT_CAP_KCAL[mainGoal];
  const adjustment = Math.sign(rawAdjustment) * Math.min(Math.abs(rawAdjustment), cap);

  const rounded =
    Math.round((tdeeValue + adjustment) / GOAL_CALORIE_ROUNDING) * GOAL_CALORIE_ROUNDING;

  const floor = CALORIE_FLOOR[sex];
  const floorApplied = rounded < floor;

  return {
    calories: floorApplied ? floor : rounded,
    floorApplied,
  };
}
