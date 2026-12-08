import type { MacroTargets } from './schema.js';
import { FAT_PERCENT_OF_CALORIES, KCAL_PER_GRAM } from './constants.js';

/** Fat is a fixed % of calories; carbs take whatever calories remain after protein and fat. */
export function macroTargets(calories: number, proteinG: number): MacroTargets {
  const fatKcal = calories * FAT_PERCENT_OF_CALORIES;
  const fatG = Math.round(fatKcal / KCAL_PER_GRAM.fat);

  const proteinKcal = proteinG * KCAL_PER_GRAM.protein;
  const carbsKcal = calories - proteinKcal - fatKcal;
  const carbsG = Math.round(carbsKcal / KCAL_PER_GRAM.carbs);

  return {
    calories,
    protein: proteinG,
    fat: fatG,
    carbs: carbsG,
  };
}
