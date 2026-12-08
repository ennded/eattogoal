import { describe, expect, it } from 'vitest';
import { computeRecipeNutrition, type FoodNutritionSource } from './computeRecipeNutrition.js';

const paneer: FoodNutritionSource = {
  per100g: { kcal: 265, protein: 18, carbs: 1.2, fat: 20.8, fibre: 0 },
  dietType: 'veg',
  jainSafe: true,
  allergens: ['milk'],
};

const wheatFlour: FoodNutritionSource = {
  per100g: { kcal: 341, protein: 12, carbs: 69, fat: 1.7, fibre: 11 },
  dietType: 'vegan',
  jainSafe: false,
  allergens: ['gluten'],
};

const chickenBreast: FoodNutritionSource = {
  per100g: { kcal: 165, protein: 31, carbs: 0, fat: 3.6, fibre: 0 },
  dietType: 'nonveg',
  jainSafe: false,
  allergens: [],
};

const egg: FoodNutritionSource = {
  per100g: { kcal: 143, protein: 13, carbs: 1.1, fat: 9.5, fibre: 0 },
  dietType: 'egg',
  jainSafe: false,
  allergens: ['egg'],
};

const foodsById: Record<string, FoodNutritionSource> = {
  paneer: paneer,
  wheatFlour: wheatFlour,
  chickenBreast: chickenBreast,
  egg: egg,
};

describe('computeRecipeNutrition', () => {
  it('sums per-serving nutrition from raw grams', () => {
    const result = computeRecipeNutrition(
      {
        ingredients: [
          { foodId: 'paneer', rawGrams: 100 },
          { foodId: 'wheatFlour', rawGrams: 50 },
        ],
      },
      foodsById,
    );

    expect(result.kcal).toBe(Math.round(265 + 341 * 0.5));
    expect(result.protein).toBeCloseTo(18 + 12 * 0.5, 1);
    expect(result.carbs).toBeCloseTo(1.2 + 69 * 0.5, 1);
    expect(result.fat).toBeCloseTo(20.8 + 1.7 * 0.5, 1);
    expect(result.fibre).toBeCloseTo(0 + 11 * 0.5, 1);
  });

  it('picks the least restrictive diet type actually present (non-veg wins)', () => {
    const result = computeRecipeNutrition(
      {
        ingredients: [
          { foodId: 'wheatFlour', rawGrams: 100 },
          { foodId: 'chickenBreast', rawGrams: 50 },
        ],
      },
      foodsById,
    );

    expect(result.dietType).toBe('nonveg');
  });

  it('picks egg over veg and vegan when no non-veg ingredient is present', () => {
    const result = computeRecipeNutrition(
      {
        ingredients: [
          { foodId: 'wheatFlour', rawGrams: 100 },
          { foodId: 'paneer', rawGrams: 50 },
          { foodId: 'egg', rawGrams: 50 },
        ],
      },
      foodsById,
    );

    expect(result.dietType).toBe('egg');
  });

  it('is jainSafe only when every ingredient is jainSafe', () => {
    const allJainSafe = computeRecipeNutrition(
      { ingredients: [{ foodId: 'paneer', rawGrams: 100 }] },
      foodsById,
    );
    expect(allJainSafe.jainSafe).toBe(true);

    const notJainSafe = computeRecipeNutrition(
      {
        ingredients: [
          { foodId: 'paneer', rawGrams: 100 },
          { foodId: 'wheatFlour', rawGrams: 50 },
        ],
      },
      foodsById,
    );
    expect(notJainSafe.jainSafe).toBe(false);
  });

  it('merges allergens from all ingredients without duplicates', () => {
    const result = computeRecipeNutrition(
      {
        ingredients: [
          { foodId: 'paneer', rawGrams: 100 },
          { foodId: 'wheatFlour', rawGrams: 50 },
          { foodId: 'egg', rawGrams: 50 },
        ],
      },
      foodsById,
    );

    expect(result.allergens).toEqual(['egg', 'gluten', 'milk']);
  });

  it('handles a zero-gram ingredient without NaN, contributing no nutrition', () => {
    const result = computeRecipeNutrition(
      {
        ingredients: [
          { foodId: 'paneer', rawGrams: 0 },
          { foodId: 'wheatFlour', rawGrams: 100 },
        ],
      },
      foodsById,
    );

    expect(result.kcal).toBe(341);
    expect(result.protein).toBeCloseTo(12, 1);
    // still merges diet classification / allergens even at 0 g
    expect(result.dietType).toBe('veg');
    expect(result.allergens).toContain('milk');
  });

  it('returns all zeros for an empty ingredient list', () => {
    const result = computeRecipeNutrition({ ingredients: [] }, foodsById);

    expect(result).toEqual({
      kcal: 0,
      protein: 0,
      carbs: 0,
      fat: 0,
      fibre: 0,
      dietType: 'vegan',
      jainSafe: true,
      allergens: [],
    });
  });

  it('throws for an unknown foodId', () => {
    expect(() =>
      computeRecipeNutrition({ ingredients: [{ foodId: 'missing', rawGrams: 10 }] }, foodsById),
    ).toThrow(/unknown foodId/i);
  });
});
