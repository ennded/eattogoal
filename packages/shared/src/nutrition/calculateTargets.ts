import type { ProfileInput, NutritionTargets } from './schema.js';
import { CALC_VERSION } from './constants.js';
import { bmr } from './bmr.js';
import { tdee } from './tdee.js';
import { goalCalories } from './goalCalories.js';
import { proteinTarget } from './proteinTarget.js';
import { macroTargets } from './macroTargets.js';

/** Runs the full calorie/macro calculation pipeline for a profile and tags the result with the calc version. */
export function calculateTargets(profile: ProfileInput): NutritionTargets {
  const bmrValue = bmr(
    profile.sex,
    profile.weightKg,
    profile.heightCm,
    profile.age,
    profile.indianAdjustment,
  );
  const tdeeValue = tdee(bmrValue, profile.activity);
  const { calories, floorApplied } = goalCalories(tdeeValue, profile.mainGoal, profile.sex);
  const protein = proteinTarget(
    profile.weightKg,
    profile.heightCm,
    profile.mainGoal,
    profile.addOns,
  );
  const macros = macroTargets(calories, protein);

  return {
    calcVersion: CALC_VERSION,
    bmr: bmrValue,
    tdee: tdeeValue,
    calories: macros.calories,
    floorApplied,
    protein: macros.protein,
    fat: macros.fat,
    carbs: macros.carbs,
  };
}
