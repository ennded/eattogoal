import type { Sex } from './schema.js';
import { BMR_SEX_CONSTANT, BMR_INDIAN_ADJUSTMENT_FACTOR } from './constants.js';

/** Mifflin-St Jeor basal metabolic rate, in kcal/day. */
export function bmr(
  sex: Sex,
  weightKg: number,
  heightCm: number,
  age: number,
  indianAdjustment = false,
): number {
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age + BMR_SEX_CONSTANT[sex];
  return indianAdjustment ? base * BMR_INDIAN_ADJUSTMENT_FACTOR : base;
}
