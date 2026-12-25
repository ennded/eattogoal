import { describe, it, expect } from 'vitest';
import {
  sexSchema,
  activityLevelSchema,
  mainGoalSchema,
  proteinAddOnSchema,
  profileInputSchema,
  weighInSchema,
  macroTargetsSchema,
  calorieTargetSchema,
  nutritionTargetsSchema,
  dayTargetSchema,
  plannedDishSchema,
  plannedMealSchema,
  plannedDaySchema,
  weekPlanSchema,
  checkPlanTargetsSchema,
  checkPlanPrefsSchema,
  checkPlanResultSchema,
} from './schema.js';

describe('nutrition schemas', () => {
  it('parses every sex, activity level, main goal and add-on', () => {
    for (const sex of ['male', 'female', 'other', 'prefer_not_to_say']) {
      expect(sexSchema.parse(sex)).toBe(sex);
    }
    for (const activity of ['sitting', 'light', 'active', 'very_active']) {
      expect(activityLevelSchema.parse(activity)).toBe(activity);
    }
    for (const goal of ['lose', 'gain', 'build_muscle', 'eat_healthy']) {
      expect(mainGoalSchema.parse(goal)).toBe(goal);
    }
    expect(proteinAddOnSchema.parse('more_protein')).toBe('more_protein');
  });

  it('rejects an invalid sex', () => {
    expect(() => sexSchema.parse('unknown')).toThrow();
  });

  it('parses a profile input and defaults addOns/indianAdjustment', () => {
    const parsed = profileInputSchema.parse({
      sex: 'male',
      weightKg: 72,
      heightCm: 170,
      age: 27,
      activity: 'active',
      mainGoal: 'build_muscle',
    });
    expect(parsed.addOns).toEqual([]);
    expect(parsed.indianAdjustment).toBe(false);
  });

  it('rejects a non-positive weight in a profile input', () => {
    expect(() =>
      profileInputSchema.parse({
        sex: 'male',
        weightKg: 0,
        heightCm: 170,
        age: 27,
        activity: 'active',
        mainGoal: 'build_muscle',
      }),
    ).toThrow();
  });

  it('parses a weigh-in', () => {
    expect(weighInSchema.parse({ date: '2026-01-01', weightKg: 70 })).toEqual({
      date: '2026-01-01',
      weightKg: 70,
    });
  });

  it('parses macro targets, a calorie target and full nutrition targets', () => {
    expect(
      macroTargetsSchema.parse({ calories: 2000, protein: 100, fat: 56, carbs: 275 }),
    ).toBeTruthy();
    expect(calorieTargetSchema.parse({ calories: 2000, floorApplied: false })).toBeTruthy();
    expect(
      nutritionTargetsSchema.parse({
        calcVersion: '1.0.0',
        bmr: 1600,
        tdee: 2500,
        calories: 2500,
        floorApplied: false,
        protein: 100,
        fat: 70,
        carbs: 300,
      }),
    ).toBeTruthy();
  });

  it('parses a day target', () => {
    expect(
      dayTargetSchema.parse({ calories: 2000, protein: 100, carbs: 275, fat: 56 }),
    ).toBeTruthy();
  });

  it('parses a planned dish, meal, day and full week plan', () => {
    const dish = plannedDishSchema.parse({
      recipeId: 'r1',
      dietType: 'veg',
      allergens: ['milk'],
      price: 50,
    });
    expect(dish.recipeId).toBe('r1');

    const meal = plannedMealSchema.parse({ mealType: 'lunch', dish });
    expect(meal.mealType).toBe('lunch');

    const day = plannedDaySchema.parse({ calories: 2000, protein: 100, fat: 56, meals: [meal] });
    expect(day.meals).toHaveLength(1);

    const week = weekPlanSchema.parse({ days: Array.from({ length: 7 }, () => day) });
    expect(week.days).toHaveLength(7);
  });

  it('rejects a week plan without exactly 7 days', () => {
    expect(() => weekPlanSchema.parse({ days: [] })).toThrow();
  });

  it('parses check-plan targets, prefs and result', () => {
    expect(
      checkPlanTargetsSchema.parse({ calories: 2000, floor: 1500, protein: 100 }),
    ).toBeTruthy();
    expect(
      checkPlanPrefsSchema.parse({
        dietType: 'veg',
        allergens: [],
        dislikedRecipeIds: [],
        weeklyBudget: 1500,
      }),
    ).toBeTruthy();
    expect(checkPlanResultSchema.parse({ pass: true, failedRules: [] })).toBeTruthy();
  });
});
