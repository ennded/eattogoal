import type { DayTarget } from './schema.js';
import { WORKOUT_DAY_CARB_BUMP_PERCENT } from './constants.js';

/**
 * Shifts ~10% of each workout day's calories into carbs, funded by an equal-and-opposite
 * carb reduction spread evenly across the remaining days, so the weekly calorie total is unchanged.
 * If every day is a workout day there is nothing to take the offset from, so the week is returned as-is.
 */
export function workoutDayAdjust(
  weekTargets: DayTarget[],
  workoutDayIndices: number[],
): DayTarget[] {
  const workoutSet = new Set(workoutDayIndices);
  const restCount = weekTargets.length - workoutSet.size;

  if (restCount <= 0) {
    return weekTargets.map((day) => ({ ...day }));
  }

  let totalBump = 0;
  const bumped = weekTargets.map((day, index) => {
    if (!workoutSet.has(index)) {
      return { ...day };
    }
    const bump = day.calories * WORKOUT_DAY_CARB_BUMP_PERCENT;
    totalBump += bump;
    return {
      ...day,
      calories: day.calories + bump,
      carbs: day.carbs + bump / 4,
    };
  });

  const reductionPerRestDay = totalBump / restCount;

  return bumped.map((day, index) => {
    if (workoutSet.has(index)) {
      return day;
    }
    return {
      ...day,
      calories: day.calories - reductionPerRestDay,
      carbs: day.carbs - reductionPerRestDay / 4,
    };
  });
}
