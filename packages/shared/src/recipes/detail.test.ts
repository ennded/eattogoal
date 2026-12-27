import { describe, expect, it } from 'vitest';
import { recipeDetailResponseSchema, scaleIngredients } from './detail.js';
import { recipeInputSchema, recipeUpdateSchema } from '../schemas/recipe.js';

const ID = '507f1f77bcf86cd799439011';
const body = {
  id: ID,
  name: 'Dal Tadka',
  cookMinutes: 25,
  steps: ['Boil the dal.', 'Add the tadka.'],
  ingredients: [{ foodId: ID, name: 'Toor Dal', rawGrams: 53 }],
  allergens: ['mustard'],
  mayContain: ['gluten'],
  nutrition: { kcal: 230, protein: 12, carbs: 32, fat: 6, fibre: 5 },
};

describe('recipeDetailResponseSchema', () => {
  it('accepts a recipe, also without steps or time', () => {
    expect(recipeDetailResponseSchema.safeParse(body).success).toBe(true);
    expect(recipeDetailResponseSchema.safeParse({ ...body, steps: [], cookMinutes: null }).success).toBe(true);
  });

  it('rejects a bad body', () => {
    expect(recipeDetailResponseSchema.safeParse({ ...body, cookMinutes: 0 }).success).toBe(false);
    // The allergens may never be left out by mistake
    expect(recipeDetailResponseSchema.safeParse({ ...body, allergens: undefined }).success).toBe(false);
    expect(recipeDetailResponseSchema.safeParse({ ...body, mayContain: undefined }).success).toBe(false);
    expect(recipeDetailResponseSchema.safeParse({ ...body, ingredients: [{ foodId: ID, rawGrams: 5 }] }).success).toBe(false);
  });
});

describe('scaleIngredients', () => {
  const ingredients = [
    { foodId: ID, name: 'Toor Dal', rawGrams: 53 },
    { foodId: ID, name: 'Salt', rawGrams: 1.5 },
  ];

  it('multiplies raw grams by the portion', () => {
    expect(scaleIngredients(ingredients, 1.5)).toEqual([
      { foodId: ID, name: 'Toor Dal', rawGrams: 80 },
      { foodId: ID, name: 'Salt', rawGrams: 2.3 },
    ]);
    expect(scaleIngredients(ingredients, 1).map((i) => i.rawGrams)).toEqual([53, 1.5]);
  });
});

describe('recipe steps and cooking time', () => {
  const recipe = {
    name: 'Dal',
    ingredients: [{ foodId: ID, rawGrams: 50 }],
    mealTypes: ['lunch'],
    regions: ['pan_indian'],
    styles: ['home'],
    servingMeasure: { portionMeasureId: ID, quantity: 1 },
  };

  it('a new recipe starts with no steps and no time', () => {
    expect(recipeInputSchema.parse(recipe)).toMatchObject({ steps: [], cookMinutes: null });
  });

  it('allows at most 20 steps of 500 characters, and a whole number of minutes from 1 to 600', () => {
    const ok = (extra: object) => recipeInputSchema.safeParse({ ...recipe, ...extra }).success;
    expect(ok({ steps: Array.from({ length: 20 }, () => 'x'.repeat(500)), cookMinutes: 600 })).toBe(true);
    expect(ok({ cookMinutes: 1 })).toBe(true);
    expect(ok({ steps: Array.from({ length: 21 }, () => 'Stir.') })).toBe(false);
    expect(ok({ steps: ['x'.repeat(501)] })).toBe(false);
    expect(ok({ steps: ['   '] })).toBe(false);
    for (const cookMinutes of [0, 601, 12.5, -5]) expect(ok({ cookMinutes }), String(cookMinutes)).toBe(false);
  });

  it('an edit that leaves out steps and time does not reset them', () => {
    const update = recipeUpdateSchema.parse({ name: 'New name' });
    expect('steps' in update).toBe(false);
    expect('cookMinutes' in update).toBe(false);
    expect(recipeUpdateSchema.parse({ cookMinutes: null, steps: [] })).toMatchObject({ cookMinutes: null, steps: [] });
  });
});
