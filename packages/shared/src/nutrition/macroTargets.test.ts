import { describe, it, expect } from 'vitest';
import { macroTargets } from './macroTargets.js';

describe('macroTargets', () => {
  it('matches the worked example: 2820 kcal, 115g protein -> fat 78g, carbs 414g', () => {
    const result = macroTargets(2820, 115);
    expect(result.fat).toBe(78);
    expect(result.carbs).toBe(414);
    expect(result.protein).toBe(115);
    expect(result.calories).toBe(2820);
  });

  it('sets fat to 25% of calories', () => {
    const result = macroTargets(2000, 100);
    expect(result.fat).toBe(Math.round((2000 * 0.25) / 9));
  });

  it('gives carbs whatever calories remain after protein and the exact (unrounded) fat calories', () => {
    const result = macroTargets(2000, 100);
    const remaining = 2000 - 100 * 4 - 2000 * 0.25;
    expect(result.carbs).toBe(Math.round(remaining / 4));
  });

  it('rounds all grams to whole numbers', () => {
    const result = macroTargets(2001, 101);
    expect(Number.isInteger(result.fat)).toBe(true);
    expect(Number.isInteger(result.carbs)).toBe(true);
  });
});
