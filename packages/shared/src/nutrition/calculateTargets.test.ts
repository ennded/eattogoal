import { describe, it, expect } from 'vitest';
import { calculateTargets } from './calculateTargets.js';
import { CALC_VERSION } from './constants.js';
import type { ProfileInput } from './schema.js';

describe('calculateTargets', () => {
  it('matches the worked example end to end', () => {
    const profile: ProfileInput = {
      sex: 'male',
      age: 27,
      heightCm: 170,
      weightKg: 72,
      activity: 'active',
      mainGoal: 'build_muscle',
      addOns: [],
      indianAdjustment: false,
    };

    const result = calculateTargets(profile);

    expect(result.bmr).toBe(1652.5);
    expect(result.tdee).toBe(2561);
    expect(result.calories).toBe(2820);
    expect(result.protein).toBe(115);
    expect(result.fat).toBe(78);
    expect(result.carbs).toBe(414);
    expect(result.floorApplied).toBe(false);
    expect(result.calcVersion).toBe(CALC_VERSION);
  });

  it('applies the calorie floor end to end for a very low TDEE', () => {
    const profile: ProfileInput = {
      sex: 'female',
      age: 60,
      heightCm: 150,
      weightKg: 45,
      activity: 'sitting',
      mainGoal: 'lose',
      addOns: [],
      indianAdjustment: false,
    };

    const result = calculateTargets(profile);
    expect(result.floorApplied).toBe(true);
    expect(result.calories).toBe(1200);
  });
});
