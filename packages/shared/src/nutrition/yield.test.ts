import { describe, expect, it } from 'vitest';
import { foodInputSchema, foodUpdateSchema } from '../schemas/food.js';
import { cookedToRawGrams, rawToCookedGrams } from './yield.js';

describe('yield factor', () => {
  it('rice grows and chicken shrinks when cooked', () => {
    expect(cookedToRawGrams(200, 2.8)).toBe(71.4);
    expect(rawToCookedGrams(71.4, 2.8)).toBe(199.9);
    expect(cookedToRawGrams(150, 0.73)).toBe(205.5);
    expect(rawToCookedGrams(205.5, 0.73)).toBe(150);
  });
  it.each([0, -1, NaN])('refuses a factor of %s', (factor) => {
    expect(() => rawToCookedGrams(100, factor)).toThrow(RangeError);
    expect(() => cookedToRawGrams(100, factor)).toThrow(RangeError);
  });
});

describe('food schemas', () => {
  const food = { name: 'Rice', category: 'grain', per100g: { kcal: 365, protein: 7.1, carbs: 80, fat: 0.7, fibre: 1.3 }, dietType: 'vegan' };
  it('yieldFactor is optional and must be above 0', () => {
    expect(foodInputSchema.safeParse(food).success).toBe(true);
    expect(foodInputSchema.safeParse({ ...food, yieldFactor: 2.8 }).success).toBe(true);
    for (const yieldFactor of [0, -1, 11]) expect(foodInputSchema.safeParse({ ...food, yieldFactor }).success).toBe(false);
  });
  it('an update changes only the fields that were sent', () => {
    expect(foodUpdateSchema.parse({ yieldFactor: 2.8 })).toEqual({ yieldFactor: 2.8 });
    expect(foodUpdateSchema.parse({})).toEqual({});
  });
});
