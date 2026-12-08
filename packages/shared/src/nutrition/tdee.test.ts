import { describe, it, expect } from 'vitest';
import { tdee } from './tdee.js';

describe('tdee', () => {
  it('matches the worked example: BMR 1652.5, active', () => {
    expect(tdee(1652.5, 'active')).toBe(2561);
  });

  it('applies each activity multiplier', () => {
    expect(tdee(1000, 'sitting')).toBe(1200);
    expect(tdee(1000, 'light')).toBe(1375);
    expect(tdee(1000, 'active')).toBe(1550);
    expect(tdee(1000, 'very_active')).toBe(1725);
  });

  it('rounds to the nearest whole kcal', () => {
    expect(tdee(1653, 'light')).toBe(Math.round(1653 * 1.375));
  });
});
