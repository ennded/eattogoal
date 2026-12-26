import { describe, expect, it } from 'vitest';
import { minWeeklyBudget, saveCaloriesRequestSchema, bodySchema, activitySchema, foodHabitsSchema, budgetSchema, consentsSchema } from './schema.js';
import { healthCheckSchema, healthConditionsFor, isEligible } from './healthCheck.js';

describe('bodySchema', () => {
  it('accepts valid adult body', () => {
    expect(bodySchema.safeParse({ age: 27, sex: 'male', heightCm: 170, weightKg: 72 }).success).toBe(true);
  });

  it('accepts "other" as gender', () => {
    expect(bodySchema.safeParse({ age: 27, sex: 'other', heightCm: 170, weightKg: 72 }).success).toBe(true);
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
  it('needs at least Rs 500 for each person when the budget is edited', () => {
    expect([minWeeklyBudget(1), minWeeklyBudget(4)]).toEqual([500, 2000]);
  });

  it.each([0, -100, 499, 50001, 1500.5, '2000', null])('rejects the budget %s', (weeklyBudgetInr) => {
    expect(budgetSchema.safeParse({ weeklyBudgetInr, householdSize: 1, treatMealsPerWeek: 0 }).success).toBe(false);
  });

  it('calories must be a whole number, and nothing else can be sent', () => {
    expect(saveCaloriesRequestSchema.safeParse({ calories: 1800 }).success).toBe(true);
    for (const body of [{ calories: 1800.5 }, { calories: '1800' }, {}, { calories: 1800, protein: 10 }]) {
      expect(saveCaloriesRequestSchema.safeParse(body).success).toBe(false);
    }
  });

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
  it('takes one yes or no', () => {
    expect(healthCheckSchema.safeParse({ anyApply: false }).success).toBe(true);
    expect(healthCheckSchema.safeParse({ anyApply: true }).success).toBe(true);
  });

  it('rejects a missing or non-boolean answer', () => {
    expect(healthCheckSchema.safeParse({}).success).toBe(false);
    expect(healthCheckSchema.safeParse({ anyApply: 'yes' }).success).toBe(false);
  });

  it('refuses the name of a condition, so it can never be saved', () => {
    expect(healthCheckSchema.safeParse({ anyApply: true, hasPcos: true }).success).toBe(false);
  });
});

describe('isEligible', () => {
  it('is true only when nothing on the list applies', () => {
    expect(isEligible({ anyApply: false })).toBe(true);
    expect(isEligible({ anyApply: true })).toBe(false);
  });
});

describe('healthConditionsFor', () => {
  const everyone = ['kidney_or_liver', 'diabetes_or_insulin', 'high_cholesterol', 'eating_disorder'];
  const keys = (sex: Parameters<typeof healthConditionsFor>[0]) => healthConditionsFor(sex).map((c) => c.key);

  it('hides pregnancy, breastfeeding and PCOS for male', () => {
    expect(keys('male')).toEqual(everyone);
  });

  it.each(['female', 'other', 'prefer_not_to_say', null, undefined] as const)('shows the full list for %s', (sex) => {
    expect(keys(sex)).toEqual(['pregnant_or_breastfeeding', 'pcos', ...everyone]);
  });
});
