import type { MainGoal, ProteinAddOn } from './schema.js';
import {
  PROTEIN_G_PER_KG,
  PROTEIN_ADD_ON_G_PER_KG,
  PROTEIN_G_PER_KG_CAP,
  PROTEIN_G_PER_KG_FLOOR,
  PROTEIN_BMI_CAP,
} from './constants.js';

/** Daily protein target in grams, using the weight at BMI 24.9 instead of actual weight above that BMI. */
export function proteinTarget(
  weightKg: number,
  heightCm: number,
  mainGoal: MainGoal,
  addOns: ProteinAddOn[] = [],
): number {
  const heightM = heightCm / 100;
  const bmi = weightKg / (heightM * heightM);
  const weightForCalc = bmi > PROTEIN_BMI_CAP ? PROTEIN_BMI_CAP * heightM * heightM : weightKg;

  // An add-on that does not change protein (budget, quick meals, home style) counts as 0, never NaN.
  const addOnTotal = addOns.reduce((sum, addOn) => sum + (PROTEIN_ADD_ON_G_PER_KG[addOn] ?? 0), 0);
  const gPerKg = Math.min(
    Math.max(PROTEIN_G_PER_KG[mainGoal] + addOnTotal, PROTEIN_G_PER_KG_FLOOR),
    PROTEIN_G_PER_KG_CAP,
  );

  return Math.round(gPerKg * weightForCalc);
}
