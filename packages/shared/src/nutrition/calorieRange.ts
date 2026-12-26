import { CALORIE_FLOOR } from './constants.js';
import type { Sex } from './schema.js';

/** The user may move the daily calories up or down by this share of the calculated target. */
export const CALORIE_CHANGE_MAX_PERCENT = 10;
/** The limits are whole tens, rounded towards the target, so they are never past 10%. */
export const CALORIE_CHANGE_STEP = 10;

export interface CalorieRange {
  /** The calculated target, without the user's change. 10% is always measured from here. */
  base: number;
  min: number;
  max: number;
  /** The lowest safe calories for this user. `min` is never below it. */
  floor: number;
}

/** What the user may choose: 10% around the calculated target, and never below the calorie floor. */
export function calorieRange(base: number, sex: Sex): CalorieRange {
  const floor = CALORIE_FLOOR[sex];
  const percentOf = (percent: number) => (base * percent) / 100 / CALORIE_CHANGE_STEP;
  const lowest = Math.ceil(percentOf(100 - CALORIE_CHANGE_MAX_PERCENT)) * CALORIE_CHANGE_STEP;
  const highest = Math.floor(percentOf(100 + CALORIE_CHANGE_MAX_PERCENT)) * CALORIE_CHANGE_STEP;
  const min = Math.max(floor, lowest);
  return { base, min, max: Math.max(min, highest), floor };
}

export const isInCalorieRange = (calories: number, range: CalorieRange) => calories >= range.min && calories <= range.max;
