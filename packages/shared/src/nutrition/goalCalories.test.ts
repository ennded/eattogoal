import { describe, it, expect } from 'vitest';
import { goalCalories } from './goalCalories.js';

describe('goalCalories', () => {
  it('matches the worked example: TDEE 2561, build muscle, male -> 2820', () => {
    const result = goalCalories(2561, 'build_muscle', 'male');
    expect(result.calories).toBe(2820);
    expect(result.floorApplied).toBe(false);
  });

  it('eat_healthy keeps TDEE, rounded to the nearest 10', () => {
    expect(goalCalories(2561, 'eat_healthy', 'male').calories).toBe(2560);
  });

  it('caps the lose deficit at 500 kcal', () => {
    // 20% of 4000 is 800, which would exceed the 500 cap.
    expect(goalCalories(4000, 'lose', 'male').calories).toBe(3500);
  });

  it('caps the gain surplus at 500 kcal', () => {
    // 15% of 4000 is 600, which would exceed the 500 cap.
    expect(goalCalories(4000, 'gain', 'male').calories).toBe(4500);
  });

  it('caps the build_muscle surplus at 300 kcal', () => {
    // 10% of 4000 is 400, which would exceed the 300 cap.
    expect(goalCalories(4000, 'build_muscle', 'male').calories).toBe(4300);
  });

  it('does not cap a lose deficit under 500 kcal', () => {
    // 20% of 2000 is 400, under the 500 cap.
    expect(goalCalories(2000, 'lose', 'male').calories).toBe(1600);
  });

  it('rounds to the nearest 10', () => {
    expect(goalCalories(1996, 'eat_healthy', 'male').calories).toBe(2000);
    expect(goalCalories(1994, 'eat_healthy', 'male').calories).toBe(1990);
  });

  it('applies the female floor of 1200', () => {
    const result = goalCalories(1000, 'lose', 'female');
    expect(result.calories).toBe(1200);
    expect(result.floorApplied).toBe(true);
  });

  it('applies the male floor of 1500', () => {
    const result = goalCalories(1000, 'lose', 'male');
    expect(result.calories).toBe(1500);
    expect(result.floorApplied).toBe(true);
  });

  it.each(['other', 'prefer_not_to_say'] as const)('applies the "%s" floor of 1350', (sex) => {
    const result = goalCalories(1000, 'lose', sex);
    expect(result.calories).toBe(1350);
    expect(result.floorApplied).toBe(true);
  });

  it('does not apply the floor when the result is above it', () => {
    const result = goalCalories(2561, 'build_muscle', 'male');
    expect(result.floorApplied).toBe(false);
  });
});
