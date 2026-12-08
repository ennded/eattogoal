import { describe, it, expect } from 'vitest';
import { workoutDayAdjust } from './workoutDayAdjust.js';
import type { DayTarget } from './schema.js';

function makeWeek(): DayTarget[] {
  return Array.from({ length: 7 }, () => ({ calories: 2000, protein: 150, carbs: 300, fat: 60 }));
}

describe('workoutDayAdjust', () => {
  it('keeps the weekly calorie total unchanged', () => {
    const week = makeWeek();
    const result = workoutDayAdjust(week, [0, 2, 4]);

    const totalBefore = week.reduce((sum, day) => sum + day.calories, 0);
    const totalAfter = result.reduce((sum, day) => sum + day.calories, 0);
    expect(totalAfter).toBeCloseTo(totalBefore);
  });

  it('increases calories and carbs on workout days by ~10% of the base', () => {
    const week = makeWeek();
    const result = workoutDayAdjust(week, [0, 2, 4]);

    expect(result[0]!.calories).toBeCloseTo(2200);
    expect(result[0]!.carbs).toBeCloseTo(350);
  });

  it('reduces calories and carbs evenly across non-workout days to fund the bump', () => {
    const week = makeWeek();
    const result = workoutDayAdjust(week, [0, 2, 4]);

    // 3 workout days x 200kcal bump = 600kcal, spread over 4 rest days = 150kcal each.
    expect(result[1]!.calories).toBeCloseTo(1850);
    expect(result[1]!.carbs).toBeCloseTo(262.5);
  });

  it('leaves protein and fat untouched', () => {
    const week = makeWeek();
    const result = workoutDayAdjust(week, [0, 2, 4]);

    for (const day of result) {
      expect(day.protein).toBe(150);
      expect(day.fat).toBe(60);
    }
  });

  it('returns the week unchanged when every day is a workout day', () => {
    const week = makeWeek();
    const result = workoutDayAdjust(week, [0, 1, 2, 3, 4, 5, 6]);
    expect(result).toEqual(week);
  });

  it('returns the week unchanged when there are no workout days', () => {
    const week = makeWeek();
    const result = workoutDayAdjust(week, []);
    expect(result).toEqual(week);
  });
});
