import { describe, expect, it } from 'vitest';
import { bodySchema, activitySchema, foodHabitsSchema, budgetSchema, consentsSchema } from './schema.js';
import { healthCheckSchema, isEligible } from './healthCheck.js';

const allFalse = {
  isPregnant: false,
  isBreastfeeding: false,
  hasKidneyDisease: false,
  hasLiverDisease: false,
  hasDiabetesType1: false,
  hasDiabetesType2: false,
  usesInsulin: false,
  hasHighCholesterol: false,
  hasPcos: false,
  hasEatingDisorder: false,
};

describe('bodySchema', () => {
  it('accepts valid adult body', () => {
    expect(bodySchema.safeParse({ age: 27, sex: 'male', heightCm: 170, weightKg: 72 }).success).toBe(true);
  });

  it('rejects age under 18', () => {
    expect(bodySchema.safeParse({ age: 17, sex: 'male', heightCm: 170, weightKg: 60 }).success).toBe(false);
  });

  it('rejects negative weight', () => {
    expect(bodySchema.safeParse({ age: 25, sex: 'female', heightCm: 160, weightKg: -1 }).success).toBe(false);
  });
});

describe('activitySchema', () => {
  it('accepts valid activity', () => {
    expect(activitySchema.safeParse({ activityLevel: 'active', workoutDaysPerWeek: 4 }).success).toBe(true);
  });

  it('rejects workoutDaysPerWeek > 7', () => {
    expect(activitySchema.safeParse({ activityLevel: 'active', workoutDaysPerWeek: 8 }).success).toBe(false);
  });
});

describe('foodHabitsSchema', () => {
  it('accepts jain diet type', () => {
    expect(
      foodHabitsSchema.safeParse({ dietType: 'jain', allergens: [], dislikes: [], foodStyle: 'home', region: 'pan_indian' }).success,
    ).toBe(true);
  });

  it('defaults allergens and dislikes to empty arrays', () => {
    const result = foodHabitsSchema.safeParse({ dietType: 'veg', foodStyle: 'mixed', region: 'north_indian' });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.allergens).toEqual([]);
      expect(result.data.dislikes).toEqual([]);
    }
  });
});

describe('budgetSchema', () => {
  it('accepts valid budget', () => {
    expect(budgetSchema.safeParse({ weeklyBudgetInr: 2000, householdSize: 2, treatMealsPerWeek: 1 }).success).toBe(true);
  });

  it('rejects treatMealsPerWeek > 2', () => {
    expect(budgetSchema.safeParse({ weeklyBudgetInr: 2000, householdSize: 2, treatMealsPerWeek: 3 }).success).toBe(false);
  });
});

describe('consentsSchema', () => {
  it('accepts true', () => {
    expect(consentsSchema.safeParse({ dataProcessing: true }).success).toBe(true);
  });

  it('rejects false', () => {
    expect(consentsSchema.safeParse({ dataProcessing: false }).success).toBe(false);
  });
});

describe('healthCheckSchema', () => {
  it('parses all-false answers', () => {
    expect(healthCheckSchema.safeParse(allFalse).success).toBe(true);
  });

  it('rejects non-boolean values', () => {
    expect(healthCheckSchema.safeParse({ ...allFalse, isPregnant: 'yes' }).success).toBe(false);
  });
});

describe('isEligible', () => {
  it('returns true when all answers are false', () => {
    expect(isEligible(allFalse)).toBe(true);
  });

  it('returns false for pregnancy', () => {
    expect(isEligible({ ...allFalse, isPregnant: true })).toBe(false);
  });

  it('returns false for type 1 diabetes', () => {
    expect(isEligible({ ...allFalse, hasDiabetesType1: true })).toBe(false);
  });

  it('returns false for type 2 diabetes', () => {
    expect(isEligible({ ...allFalse, hasDiabetesType2: true })).toBe(false);
  });

  it('returns false for insulin use', () => {
    expect(isEligible({ ...allFalse, usesInsulin: true })).toBe(false);
  });

  it('returns false for PCOS', () => {
    expect(isEligible({ ...allFalse, hasPcos: true })).toBe(false);
  });

  it('returns false for kidney disease', () => {
    expect(isEligible({ ...allFalse, hasKidneyDisease: true })).toBe(false);
  });

  it('returns false for eating disorder', () => {
    expect(isEligible({ ...allFalse, hasEatingDisorder: true })).toBe(false);
  });

  it('returns false for high cholesterol', () => {
    expect(isEligible({ ...allFalse, hasHighCholesterol: true })).toBe(false);
  });
});
