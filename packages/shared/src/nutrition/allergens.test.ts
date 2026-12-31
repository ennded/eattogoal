import { describe, expect, it } from 'vitest';
import { recipeInputSchema, recipeUpdateSchema } from '../schemas/recipe.js';
import { SEASONING_ALLERGENS, recipeSeasoningsSchema } from '../schemas/seasonings.js';
import { HIDDEN_ALLERGENS, allergensFromName, seasoningAllergens } from './allergens.js';
import { computeRecipeNutrition, type FoodNutritionSource } from './computeRecipeNutrition.js';

const food = (name: string, extra: Partial<FoodNutritionSource> = {}): FoodNutritionSource => ({
  name, per100g: { kcal: 100, protein: 5, carbs: 10, fat: 2, fibre: 1 }, dietType: 'vegan', jainSafe: true, allergens: [], ...extra,
});

describe('masala and tempering', () => {
  it('mustard seeds, sesame and hing give their allergens', () => {
    expect(SEASONING_ALLERGENS.mustard_seeds).toEqual(['mustard']);
    expect(SEASONING_ALLERGENS.sesame_seeds).toEqual(['sesame']);
    expect(SEASONING_ALLERGENS.hing).toEqual(['gluten']);
  });

  it('keeps "in the dish" apart from "not sure"', () => {
    expect(seasoningAllergens([{ id: 'mustard_seeds', sure: true }, { id: 'hing', sure: false }])).toEqual({ contains: ['mustard'], mayContain: ['gluten'] });
    // Goda masala may add mustard, but the mustard seeds are certain
    expect(seasoningAllergens([{ id: 'mustard_seeds', sure: true }, { id: 'goda_masala', sure: false }])).toEqual({ contains: ['mustard'], mayContain: ['gluten', 'sesame'] });
    expect(seasoningAllergens([])).toEqual({ contains: [], mayContain: [] });
  });

  it('nothing recorded counts as every allergen that masala can hide', () => {
    expect(HIDDEN_ALLERGENS).toEqual(['gluten', 'mustard', 'sesame']);
    expect(seasoningAllergens(null)).toEqual({ contains: [], mayContain: ['gluten', 'mustard', 'sesame'] });
  });

  it('a recipe gets the sure and the unsure ones, next to those of its foods', () => {
    const foods = { rice: food('Rice'), curd: food('Curd', { dietType: 'veg', allergens: ['milk'] }) };
    const ingredients = [{ foodId: 'rice', rawGrams: 50 }, { foodId: 'curd', rawGrams: 100 }];
    const of = (seasonings: Parameters<typeof seasoningAllergens>[0]) => computeRecipeNutrition({ ingredients, seasonings }, foods).allergens;
    expect(of([])).toEqual(['milk']);
    expect(of([{ id: 'mustard_seeds', sure: true }, { id: 'hing', sure: false }])).toEqual(['gluten', 'milk', 'mustard']);
    expect(of(null)).toEqual(['gluten', 'milk', 'mustard', 'sesame']);
  });

  it('a new recipe starts as "not recorded", an edit does not reset it, and a masala is listed once', () => {
    const id = '507f1f77bcf86cd799439011';
    const recipe = { name: 'Dal', ingredients: [{ foodId: id, rawGrams: 50 }], mealTypes: ['lunch'], regions: ['pan_indian'], styles: ['home'], servingMeasure: { portionMeasureId: id, quantity: 1 } };
    expect(recipeInputSchema.parse(recipe).seasonings).toBeNull();
    expect('seasonings' in recipeUpdateSchema.parse({ name: 'New name' })).toBe(false);
    expect(recipeSeasoningsSchema.safeParse([{ id: 'hing', sure: true }, { id: 'hing', sure: false }]).success).toBe(false);
    expect(recipeSeasoningsSchema.safeParse([{ id: 'magic', sure: true }]).success).toBe(false);
  });
});

describe('masala with hidden onion or garlic', () => {
  const foods = { rice: food('Rice') };
  const jain = (seasonings: Parameters<typeof seasoningAllergens>[0]) => computeRecipeNutrition({ ingredients: [{ foodId: 'rice', rawGrams: 50 }], seasonings }, foods).jainSafe;
  it('is never Jain-safe', () => {
    expect(jain([{ id: 'kashmiri_masala', sure: true }])).toBe(false);
    expect(jain([{ id: 'kashmiri_masala', sure: false }])).toBe(false);
    expect(jain([{ id: 'hing', sure: true }])).toBe(true);
    expect(jain(null)).toBe(true);
  });
  it('the regional mixes give their allergens', () => {
    const of = (id: keyof typeof SEASONING_ALLERGENS) => seasoningAllergens([{ id, sure: true }]).contains;
    expect(of('panch_phoron')).toEqual(['mustard']);
    expect(of('bisi_bele_bath_powder')).toEqual(['gluten', 'mustard']);
    expect(of('jeeravan_masala')).toEqual(['gluten']);
  });
});

describe('allergens from the food name', () => {
  it.each([
    ['Mustard Oil', ['mustard']], ['Soya Chunks', ['soy']], ['Tofu', ['soy']], ['Peanuts', ['peanut']], ['Low-Fat Curd', ['milk']], ['Paneer', ['milk']],
    ['Wheat Flour (Atta)', ['gluten']], ['Rava', ['gluten']], ['Oats', ['gluten']], ['Til', ['sesame']], ['Egg', ['egg']],
    ['Peanut Butter', ['peanut']], ['Coconut Milk', []], ['Soya Milk', ['soy']], ['Buckwheat', []], ['Rice', []], ['Eggplant', []], ['Jowar Flour', []],
    // Fish and shellfish are two allergies: "shellfish" and "crayfish" are not fish
    ['Rohu', ['fish']], ['Surmai', ['fish']], ['Fish (Any)', ['fish']], ['Machhli', ['fish']], ['Hilsa', ['fish']], ['Bangda (Mackerel)', ['fish']], ['Fish Sauce', ['fish']],
    ['Prawns', ['shellfish']], ['Jhinga', ['shellfish']], ['Dried Shrimp', ['shellfish']], ['Crab', ['shellfish']], ['Shellfish', ['shellfish']], ['Shell fish', ['shellfish']], ['Crayfish', ['shellfish']], ['Squid', ['shellfish']],
    ['Oyster Mushroom', []],
    ['Cashews', ['tree_nut']], ['Kaju', ['tree_nut']], ['Cashew Nut Powder', ['tree_nut']], ['Badam', ['tree_nut']], ['Walnut', ['tree_nut']], ['Pista', ['tree_nut']], ['Coconut', []], ['Nutmeg', []],
    ['Butter', ['milk']], ['Cream', ['milk']], ['Fresh Cream', ['milk']], ['Malai', ['milk']], ['Makhan', ['milk']], ['Buttermilk', ['milk']], ['Chaas', ['milk']],
    ['Coconut Cream', []], ['Cashew Butter', ['tree_nut']], ['Almond Milk', ['tree_nut']], ['Cream of Tartar', []], ['Butter Beans', []],
  ])('%s: %j', (name, expected) => {
    expect(allergensFromName(name)).toEqual(expected);
  });

  it('a food without its allergen ticked still gives it to the recipe', () => {
    expect(computeRecipeNutrition({ ingredients: [{ foodId: 'o', rawGrams: 5 }], seasonings: [] }, { o: food('Mustard Oil') }).allergens).toEqual(['mustard']);
  });
});
