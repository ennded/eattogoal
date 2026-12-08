import type { ActivityLevel } from './schema.js';
import { ACTIVITY_MULTIPLIER } from './constants.js';

/** Total daily energy expenditure, in kcal/day (rounded to the nearest whole kcal). */
export function tdee(bmrValue: number, activity: ActivityLevel): number {
  return Math.round(bmrValue * ACTIVITY_MULTIPLIER[activity]);
}
