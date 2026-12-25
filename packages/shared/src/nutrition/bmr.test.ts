import { describe, it, expect } from 'vitest';
import { bmr } from './bmr.js';

describe('bmr', () => {
  it('matches the worked example: male, 27, 170cm, 72kg', () => {
    expect(bmr('male', 72, 170, 27)).toBe(1652.5);
  });

  it('adds +5 for male', () => {
    expect(bmr('male', 70, 170, 30)).toBe(10 * 70 + 6.25 * 170 - 5 * 30 + 5);
  });

  it('subtracts 161 for female', () => {
    expect(bmr('female', 70, 170, 30)).toBe(10 * 70 + 6.25 * 170 - 5 * 30 - 161);
  });

  it('uses the average of male and female for "other" and "prefer not to say"', () => {
    const male = bmr('male', 70, 170, 30);
    const female = bmr('female', 70, 170, 30);
    expect(bmr('prefer_not_to_say', 70, 170, 30)).toBeCloseTo((male + female) / 2);
    expect(bmr('other', 70, 170, 30)).toBeCloseTo((male + female) / 2);
  });

  it('applies the Indian adjustment only when the flag is set', () => {
    const base = bmr('male', 70, 170, 30);
    expect(bmr('male', 70, 170, 30, false)).toBe(base);
    expect(bmr('male', 70, 170, 30, true)).toBeCloseTo(base * 0.95);
  });

  it('defaults the Indian adjustment to off', () => {
    expect(bmr('male', 70, 170, 30)).toBe(bmr('male', 70, 170, 30, false));
  });
});
