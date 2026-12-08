import { describe, it, expect } from 'vitest';
import { checkPlan } from './checkPlan.js';
import type { WeekPlan, CheckPlanTargets, CheckPlanPrefs, PlannedDay } from './schema.js';

const MEAL_TYPES = ['breakfast', 'lunch', 'snack', 'dinner'] as const;

function makeDay(dayIndex: number, overrides: Partial<PlannedDay> = {}): PlannedDay {
  return {
    calories: 2000,
    protein: 100,
    fat: 56,
    meals: MEAL_TYPES.map((mealType) => ({
      mealType,
      dish: {
        recipeId: `d${dayIndex}-${mealType}`,
        dietType: 'veg' as const,
        allergens: [],
        price: 50,
      },
    })),
    ...overrides,
  };
}

function makePlan(): WeekPlan {
  return { days: Array.from({ length: 7 }, (_, i) => makeDay(i)) };
}

function baseTargets(): CheckPlanTargets {
  return { calories: 2000, floor: 1500, protein: 100 };
}

function basePrefs(): CheckPlanPrefs {
  return { dietType: 'veg', allergens: [], dislikedRecipeIds: [], weeklyBudget: 1500 };
}

describe('checkPlan', () => {
  it('passes a plan that satisfies every rule', () => {
    const result = checkPlan(makePlan(), baseTargets(), basePrefs());
    expect(result.pass).toBe(true);
    expect(result.failedRules).toEqual([]);
  });

  it('fails "calories" when a day is more than 10% off target', () => {
    const plan = makePlan();
    plan.days[0] = makeDay(0, { calories: 2500, fat: 70 });
    const result = checkPlan(plan, baseTargets(), basePrefs());
    expect(result.pass).toBe(false);
    expect(result.failedRules).toEqual(['calories']);
  });

  it('fails "floor" when every day is below the calorie floor but still within 10% of target', () => {
    const plan: WeekPlan = {
      days: Array.from({ length: 7 }, (_, i) => makeDay(i, { calories: 1450, fat: 40 })),
    };
    const targets: CheckPlanTargets = { calories: 1550, floor: 1500, protein: 100 };
    const result = checkPlan(plan, targets, basePrefs());
    expect(result.pass).toBe(false);
    expect(result.failedRules).toEqual(['floor']);
  });

  it('fails "protein" when a day is below 95% of the protein target', () => {
    const plan = makePlan();
    plan.days[0] = makeDay(0, { protein: 90 });
    const result = checkPlan(plan, baseTargets(), basePrefs());
    expect(result.pass).toBe(false);
    expect(result.failedRules).toEqual(['protein']);
  });

  it('fails "fat" when a day\'s fat is outside 20-30% of calories', () => {
    const plan = makePlan();
    plan.days[0] = makeDay(0, { fat: 30 }); // 270 kcal of 2000 = 13.5%
    const result = checkPlan(plan, baseTargets(), basePrefs());
    expect(result.pass).toBe(false);
    expect(result.failedRules).toEqual(['fat']);
  });

  it('fails "dietType" when a dish is more restrictive-breaking than the preferred diet type', () => {
    const plan = makePlan();
    plan.days[0]!.meals[0]!.dish.dietType = 'nonveg';
    const result = checkPlan(plan, baseTargets(), basePrefs());
    expect(result.pass).toBe(false);
    expect(result.failedRules).toEqual(['dietType']);
  });

  it('fails "allergens" when a dish contains a disallowed allergen', () => {
    const plan = makePlan();
    plan.days[0]!.meals[0]!.dish.allergens = ['milk'];
    const prefs: CheckPlanPrefs = { ...basePrefs(), allergens: ['milk'] };
    const result = checkPlan(plan, baseTargets(), prefs);
    expect(result.pass).toBe(false);
    expect(result.failedRules).toEqual(['allergens']);
  });

  it('fails "dislikes" when a dish is on the disliked list', () => {
    const plan = makePlan();
    const prefs = { ...basePrefs(), dislikedRecipeIds: ['d0-breakfast'] };
    const result = checkPlan(plan, baseTargets(), prefs);
    expect(result.pass).toBe(false);
    expect(result.failedRules).toEqual(['dislikes']);
  });

  it('fails "repetition" when a dish is used more than twice in the week', () => {
    const plan = makePlan();
    plan.days[0]!.meals[0]!.dish.recipeId = 'repeat-dish';
    plan.days[2]!.meals[0]!.dish.recipeId = 'repeat-dish';
    plan.days[4]!.meals[0]!.dish.recipeId = 'repeat-dish';
    const result = checkPlan(plan, baseTargets(), basePrefs());
    expect(result.pass).toBe(false);
    expect(result.failedRules).toEqual(['repetition']);
  });

  it('fails "repetition" when the same dish appears on two consecutive days', () => {
    const plan = makePlan();
    plan.days[0]!.meals[0]!.dish.recipeId = 'same-dish';
    plan.days[1]!.meals[0]!.dish.recipeId = 'same-dish';
    const result = checkPlan(plan, baseTargets(), basePrefs());
    expect(result.pass).toBe(false);
    expect(result.failedRules).toEqual(['repetition']);
  });

  it('fails "budget" when the weekly total exceeds the budget', () => {
    const plan = makePlan();
    plan.days[0]!.meals[0]!.dish.price = 10000;
    const result = checkPlan(plan, baseTargets(), basePrefs());
    expect(result.pass).toBe(false);
    expect(result.failedRules).toEqual(['budget']);
  });

  it('reports every failed rule when multiple rules fail at once', () => {
    const plan = makePlan();
    plan.days[0] = makeDay(0, { calories: 2500, fat: 70 });
    plan.days[1]!.meals[0]!.dish.price = 10000;
    const result = checkPlan(plan, baseTargets(), basePrefs());
    expect(result.pass).toBe(false);
    expect(result.failedRules).toEqual(['budget', 'calories']);
  });
});
