import { describe, expect, it } from 'vitest';
import { calorieRange, isInCalorieRange } from './calorieRange.js';

describe('calorieRange', () => {
  it('is 10% up and down from the calculated target', () => {
    expect(calorieRange(2000, 'male')).toEqual({ base: 2000, min: 1800, max: 2200, floor: 1500 });
  });

  it.each([1210, 1730, 1990, 2050, 2470, 3330])('is never past 10%% in whole tens (%i)', (base) => {
    const { min, max } = calorieRange(base, 'female');
    expect(min * 10).toBeGreaterThanOrEqual(base * 9);
    expect(max * 10).toBeLessThanOrEqual(base * 11);
    expect([min % 10, max % 10]).toEqual([0, 0]);
  });

  it.each([['female', 1200], ['male', 1500], ['other', 1350], ['prefer_not_to_say', 1350]] as const)('%s: never below the floor of %i', (sex, floor) => {
    expect(calorieRange(floor, sex)).toMatchObject({ min: floor, floor });
    expect(calorieRange(floor + 50, sex).min).toBe(floor);
  });

  it('includes both ends', () => {
    const range = calorieRange(2000, 'male');
    expect([1799, 1800, 2200, 2201].map((n) => isInCalorieRange(n, range))).toEqual([false, true, true, false]);
  });
});
