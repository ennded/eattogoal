import type { MacroTargets } from './schema.js';
import { MEAL_SPLIT_PERCENT } from './constants.js';

export interface MealShare {
  calories: number;
  protein: number;
}

export interface MealSplit {
  breakfast: MealShare;
  lunch: MealShare;
  snack: MealShare;
  dinner: MealShare;
}

/**
 * Splits daily targets across meals. Breakfast/lunch/snack are rounded independently;
 * dinner takes whatever remains so the four meals always sum exactly to the daily total.
 */
export function mealSplit(targets: MacroTargets): MealSplit {
  const breakfast: MealShare = {
    calories: Math.round(targets.calories * MEAL_SPLIT_PERCENT.breakfast.calories),
    protein: Math.round(targets.protein * MEAL_SPLIT_PERCENT.breakfast.protein),
  };
  const lunch: MealShare = {
    calories: Math.round(targets.calories * MEAL_SPLIT_PERCENT.lunch.calories),
    protein: Math.round(targets.protein * MEAL_SPLIT_PERCENT.lunch.protein),
  };
  const snack: MealShare = {
    calories: Math.round(targets.calories * MEAL_SPLIT_PERCENT.snack.calories),
    protein: Math.round(targets.protein * MEAL_SPLIT_PERCENT.snack.protein),
  };
  const dinner: MealShare = {
    calories: targets.calories - breakfast.calories - lunch.calories - snack.calories,
    protein: targets.protein - breakfast.protein - lunch.protein - snack.protein,
  };

  return { breakfast, lunch, snack, dinner };
}
