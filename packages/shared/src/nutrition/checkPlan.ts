import { DIET_TYPE_RANK } from '../schemas/enums.js';
import type { WeekPlan, CheckPlanTargets, CheckPlanPrefs, CheckPlanResult } from './schema.js';
import {
  CHECK_PLAN_CALORIE_TOLERANCE_PERCENT,
  CHECK_PLAN_PROTEIN_MIN_PERCENT,
  CHECK_PLAN_FAT_PERCENT_RANGE,
  CHECK_PLAN_MAX_WEEKLY_REPEATS,
} from './constants.js';

/** Checks a week-long plan against daily nutrition targets and the user's preferences, rule by rule. */
export function checkPlan(
  plan: WeekPlan,
  targets: CheckPlanTargets,
  prefs: CheckPlanPrefs,
): CheckPlanResult {
  const failedRules = new Set<string>();

  for (const day of plan.days) {
    if (day.calories < targets.floor) {
      failedRules.add('floor');
    }
    if (
      Math.abs(day.calories - targets.calories) >
      targets.calories * CHECK_PLAN_CALORIE_TOLERANCE_PERCENT
    ) {
      failedRules.add('calories');
    }
    if (day.protein < targets.protein * CHECK_PLAN_PROTEIN_MIN_PERCENT) {
      failedRules.add('protein');
    }
    const fatPercent = (day.fat * 9) / day.calories;
    if (
      fatPercent < CHECK_PLAN_FAT_PERCENT_RANGE.min ||
      fatPercent > CHECK_PLAN_FAT_PERCENT_RANGE.max
    ) {
      failedRules.add('fat');
    }

    for (const meal of day.meals) {
      if (DIET_TYPE_RANK[meal.dish.dietType] > DIET_TYPE_RANK[prefs.dietType]) {
        failedRules.add('dietType');
      }
      if (meal.dish.allergens.some((allergen) => prefs.allergens.includes(allergen))) {
        failedRules.add('allergens');
      }
      if (prefs.dislikedRecipeIds.includes(meal.dish.recipeId)) {
        failedRules.add('dislikes');
      }
    }
  }

  const weeklyCounts = new Map<string, number>();
  for (const day of plan.days) {
    for (const meal of day.meals) {
      weeklyCounts.set(meal.dish.recipeId, (weeklyCounts.get(meal.dish.recipeId) ?? 0) + 1);
    }
  }
  for (const count of weeklyCounts.values()) {
    if (count > CHECK_PLAN_MAX_WEEKLY_REPEATS) {
      failedRules.add('repetition');
    }
  }
  for (let i = 0; i < plan.days.length - 1; i++) {
    const todayIds = new Set(plan.days[i]!.meals.map((meal) => meal.dish.recipeId));
    const tomorrowIds = plan.days[i + 1]!.meals.map((meal) => meal.dish.recipeId);
    if (tomorrowIds.some((id) => todayIds.has(id))) {
      failedRules.add('repetition');
    }
  }

  const totalPrice = plan.days.reduce(
    (sum, day) => sum + day.meals.reduce((daySum, meal) => daySum + meal.dish.price, 0),
    0,
  );
  if (totalPrice > prefs.weeklyBudget) {
    failedRules.add('budget');
  }

  return {
    pass: failedRules.size === 0,
    failedRules: Array.from(failedRules).sort(),
  };
}
