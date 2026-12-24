import { describe, expect, it } from 'vitest';
import { foodInputSchema } from '../schemas/food.js';
import { GRAMS_PER_EGG, gramsToMl, mlToGrams } from './units.js';

describe('units', () => {
  it('converts grams and ml with density', () => {
    expect(gramsToMl(1000, 1.03)).toBe(970.9);
    expect(mlToGrams(500, 1.03)).toBe(515);
    expect(mlToGrams(1000, 0.91)).toBe(910);
    expect(gramsToMl(mlToGrams(250, 1.03), 1.03)).toBe(250);
    expect(GRAMS_PER_EGG).toBe(50);
  });

  it('refuses a missing or zero density', () => {
    expect(() => gramsToMl(100, 0)).toThrow(RangeError);
    expect(() => mlToGrams(100, Number.NaN)).toThrow(RangeError);
  });

  it('density is optional on a food and must be sensible', () => {
    const base = {
      name: 'Milk',
      category: 'dairy',
      per100g: { kcal: 61, protein: 3.2, carbs: 4.8, fat: 3.3, fibre: 0 },
      dietType: 'veg',
    };
    expect(foodInputSchema.parse(base).densityGPerMl).toBeUndefined();
    expect(foodInputSchema.parse({ ...base, densityGPerMl: 1.03 }).densityGPerMl).toBe(1.03);
    expect(foodInputSchema.safeParse({ ...base, densityGPerMl: 0 }).success).toBe(false);
  });
});
