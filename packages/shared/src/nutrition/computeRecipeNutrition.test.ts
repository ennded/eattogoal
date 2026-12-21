import { describe, expect, it } from 'vitest';
import { computeRecipeNutrition, type FoodNutritionSource } from './computeRecipeNutrition.js';

const paneer: FoodNutritionSource = {
  name: 'Paneer',
  per100g: { kcal: 265, protein: 18, carbs: 1.2, fat: 20.8, fibre: 0 },
  dietType: 'veg',
  jainSafe: true,
  allergens: ['milk'],
};

const wheatFlour: FoodNutritionSource = {
  name: 'Wheat Flour (Atta)',
  per100g: { kcal: 341, protein: 12, carbs: 69, fat: 1.7, fibre: 11 },
  dietType: 'vegan',
  jainSafe: false,
  allergens: ['gluten'],
};

const chickenBreast: FoodNutritionSource = {
  name: 'Chicken Breast',
  per100g: { kcal: 165, protein: 31, carbs: 0, fat: 3.6, fibre: 0 },
  dietType: 'nonveg',
  jainSafe: false,
  allergens: [],
};

const egg: FoodNutritionSource = {
  name: 'Egg',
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

describe('computeRecipeNutrition: Jain guard', () => {
  const jainFlagged = (name: string): FoodNutritionSource => ({
    name,
    per100g: { kcal: 40, protein: 1, carbs: 9, fat: 0.1, fibre: 2 },
    dietType: 'vegan',
    jainSafe: true, // flagged true by hand, maybe by mistake
    allergens: [],
  });

  it('stays Jain-safe when the flag is true and the name is fine', () => {
    const foods = { tomato: jainFlagged('Tomato'), paneer };
    const result = computeRecipeNutrition({ ingredients: [{ foodId: 'tomato', rawGrams: 100 }, { foodId: 'paneer', rawGrams: 50 }] }, foods);
    expect(result.jainSafe).toBe(true);
  });

  it.each(['Onion', 'Garlic', 'Potato', 'Sweet Potato', 'Carrot', 'Beetroot', 'Radish', 'Ginger', 'Fresh turmeric', 'Yam', 'Arbi', 'Mushroom', 'Honey'])(
    'is NOT Jain-safe with %s even if its flag was set to true',
    (name) => {
      const foods = { tomato: jainFlagged('Tomato'), root: jainFlagged(name) };
      const result = computeRecipeNutrition({ ingredients: [{ foodId: 'tomato', rawGrams: 100 }, { foodId: 'root', rawGrams: 20 }] }, foods);
      expect(result.jainSafe).toBe(false);
    },
  );

  it('the hand-set flag still counts: a fine name with flag false is not Jain-safe', () => {
    const foods = { rice: { ...jainFlagged('Rice'), jainSafe: false } };
    expect(computeRecipeNutrition({ ingredients: [{ foodId: 'rice', rawGrams: 100 }] }, foods).jainSafe).toBe(false);
  });

  it('turmeric powder and dry ginger stay allowed', () => {
    const foods = { haldi: jainFlagged('Turmeric powder'), sonth: jainFlagged('Dry ginger') };
    const result = computeRecipeNutrition({ ingredients: [{ foodId: 'haldi', rawGrams: 2 }, { foodId: 'sonth', rawGrams: 2 }] }, foods);
    expect(result.jainSafe).toBe(true);
  });
});
