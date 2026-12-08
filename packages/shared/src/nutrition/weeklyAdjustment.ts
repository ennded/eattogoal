import type { WeighIn, MainGoal, Sex } from './schema.js';
import {
  WEEKLY_PACE_KG,
  OFF_PACE_FRACTION,
  WEEKLY_ADJUSTMENT_KCAL,
  LARGE_WEEKLY_CHANGE_KG,
  CALORIE_FLOOR,
} from './constants.js';

export interface WeeklyAdjustmentResult {
  newTarget: number;
  floorApplied: boolean;
  changed: boolean;
  flagLargeChange: boolean;
}

/** Only ever called for goals with a non-zero expected pace (eat_healthy is filtered out by the caller). */
function isOffPace(deltaKg: number, expectedPaceKg: number): boolean {
  const sameDirection = Math.sign(deltaKg) === Math.sign(expectedPaceKg);
  return !sameDirection || Math.abs(deltaKg) < OFF_PACE_FRACTION * Math.abs(expectedPaceKg);
}

/**
 * Looks at the last two weekly weight deltas: if both are off-pace for the goal,
 * nudges the target by 100 kcal further toward the goal (never below the sex floor).
 * Also flags any single week where weight moved more than 2 kg, for user confirmation.
 */
export function weeklyAdjustment(
  weighIns: WeighIn[],
  goal: MainGoal,
  sex: Sex,
  currentTarget: number,
): WeeklyAdjustmentResult {
  const sorted = [...weighIns].sort((a, b) => a.date.localeCompare(b.date));
  const n = sorted.length;

  const latestDelta = n >= 2 ? sorted[n - 1]!.weightKg - sorted[n - 2]!.weightKg : 0;
  const flagLargeChange = n >= 2 && Math.abs(latestDelta) > LARGE_WEEKLY_CHANGE_KG;

  if (goal === 'eat_healthy' || n < 3) {
    return { newTarget: currentTarget, floorApplied: false, changed: false, flagLargeChange };
  }

  const priorDelta = sorted[n - 2]!.weightKg - sorted[n - 3]!.weightKg;
  const expectedPace = WEEKLY_PACE_KG[goal];
  const offPaceBothWeeks =
    isOffPace(latestDelta, expectedPace) && isOffPace(priorDelta, expectedPace);

  if (!offPaceBothWeeks) {
    return { newTarget: currentTarget, floorApplied: false, changed: false, flagLargeChange };
  }

  const direction = goal === 'lose' ? -1 : 1;
  const raw = currentTarget + direction * WEEKLY_ADJUSTMENT_KCAL;
  const floor = CALORIE_FLOOR[sex];
  const floorApplied = raw < floor;

  return {
    newTarget: floorApplied ? floor : raw,
    floorApplied,
    changed: true,
    flagLargeChange,
  };
}
