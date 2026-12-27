import { describe, expect, it } from 'vitest';
import { caloriesNeedNewPlan, foodSearchQuerySchema, logWeightRequestSchema, saveBodyRequestSchema, saveFoodHabitsRequestSchema } from './edit.js';

const BODY = { age: 30, sex: 'male', heightCm: 172, weightKg: 70 };
const ID = '507f1f77bcf86cd799439011';

describe('editing the profile', () => {
  it('takes a trimmed name of up to 40 letters, or none', () => {
    expect(saveBodyRequestSchema.parse({ ...BODY, name: '  Asha ' }).name).toBe('Asha');
    expect(saveBodyRequestSchema.parse(BODY).name).toBeUndefined();
    expect(saveBodyRequestSchema.safeParse({ ...BODY, name: 'a'.repeat(41) }).success).toBe(false);
  });

  it('keeps the onboarding limits', () => {
    expect(saveBodyRequestSchema.safeParse({ ...BODY, age: 17 }).success).toBe(false);
    expect(logWeightRequestSchema.safeParse({ weightKg: 19.9 }).success).toBe(false);
    expect(logWeightRequestSchema.safeParse({ weightKg: 300.1 }).success).toBe(false);
    expect(logWeightRequestSchema.safeParse({ weightKg: 71.5 }).success).toBe(true);
  });

  it('the weight log does not take a date', () => {
    expect(logWeightRequestSchema.safeParse({ weightKg: 71.5, date: '2020-01-01' }).success).toBe(false);
  });

  it('a food save without avoidFoodIds says nothing about the list', () => {
    const food = { dietType: 'veg', foodStyle: 'home', region: 'pan_indian' };
    expect(saveFoodHabitsRequestSchema.parse(food).avoidFoodIds).toBeUndefined();
    expect(saveFoodHabitsRequestSchema.safeParse({ ...food, avoidFoodIds: [ID, ID] }).success).toBe(false);
  });
});

describe('caloriesNeedNewPlan', () => {
  it.each([[2000, 2049, false], [2000, 1951, false], [2000, 2050, true], [2000, 1950, true]])('%i to %i: %s', (before, after, wanted) => {
    expect(caloriesNeedNewPlan(before, after)).toBe(wanted);
  });
});

describe('foodSearchQuerySchema', () => {
  it('takes a search or ids, not both or neither', () => {
    expect(foodSearchQuerySchema.parse({ search: ' pa ' })).toEqual({ search: 'pa' });
    expect(foodSearchQuerySchema.parse({ ids: ID })).toEqual({ ids: [ID] });
    for (const bad of [{}, { search: 'p' }, { ids: 'x' }, { search: 'paneer', ids: ID }]) expect(foodSearchQuerySchema.safeParse(bad).success).toBe(false);
  });
});
