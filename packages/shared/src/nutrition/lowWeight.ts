import type { MainGoal } from './schema.js';
import { LOW_WEIGHT_BMI } from './constants.js';

/**
 * Losing weight is not safe advice below this BMI. New weight-loss plans are then paused until the user picks another
 * goal or their weight goes up. The goal itself is never changed by code.
 */
export function isTooLightToLose(goal: MainGoal, weightKg: number | null | undefined, heightCm: number | null | undefined): boolean {
  if (goal !== 'lose' || weightKg == null || heightCm == null) return false;
  const heightM = heightCm / 100;
  return weightKg / (heightM * heightM) < LOW_WEIGHT_BMI;
}
