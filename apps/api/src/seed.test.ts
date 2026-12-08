import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { importSampleData } from './seed.js';
import { FoodModel } from './models/Food.js';
import { RecipeModel } from './models/Recipe.js';
import { clearMongoCollections, startMongoMemory, stopMongoMemory } from './test/mongoMemory.js';

beforeAll(startMongoMemory, 300_000);
afterEach(clearMongoCollections);
afterAll(stopMongoMemory);

describe('importSampleData', () => {
  it('skips and reports an invalid row while still importing the valid ones', async () => {
    const summary = await importSampleData({
      foods: [
        {
          name: 'Rice',
          category: 'grain',
          per100g: { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3, fibre: 0.4 },
          dietType: 'vegan',
        },
        {
          name: 'Broken Food',
          category: 'grain',
          // missing per100g entirely - invalid against foodInputSchema
          dietType: 'vegan',
        },
      ],
      portionMeasures: [],
      groceryItems: [],
      recipes: [],
    });

    expect(summary.inserted.foods).toBe(1);
    expect(summary.skipped).toHaveLength(1);
    expect(summary.skipped[0]).toMatchObject({ collection: 'foods', name: 'Broken Food' });
    expect(summary.skipped[0]?.reason).toMatch(/per100g/);

    const saved = await FoodModel.findOne({ name: 'Rice' });
    expect(saved).not.toBeNull();
    expect(saved?.source).toBe('Sample data');

    const broken = await FoodModel.findOne({ name: 'Broken Food' });
    expect(broken).toBeNull();
  });

  it('resolves food/portion-measure names, computes nutrition, and forces draft + sample tag', async () => {
    const summary = await importSampleData({
      foods: [
        {
          name: 'Paneer',
          category: 'dairy',
          per100g: { kcal: 265, protein: 18, carbs: 1.2, fat: 20.8, fibre: 0 },
          dietType: 'veg',
          allergens: ['milk'],
        },
      ],
      portionMeasures: [{ name: '1 katori', grams: 150, measured: true }],
      groceryItems: [],
      recipes: [
        {
          name: 'Paneer Snack',
          ingredients: [{ foodName: 'Paneer', rawGrams: 100 }],
          mealTypes: ['snack'],
          regions: ['pan_indian'],
          styles: ['home'],
          status: 'approved',
          servingMeasure: { portionMeasureName: '1 katori', quantity: 1 },
        },
      ],
    });

    expect(summary.skipped).toHaveLength(0);
    expect(summary.inserted.recipes).toBe(1);

    const recipe = await RecipeModel.findOne({ name: 'Paneer Snack' });
    expect(recipe).not.toBeNull();
    expect(recipe?.status).toBe('draft');
    expect(recipe?.tags).toContain('sample');
    expect(recipe?.computed.nutrition.kcal).toBe(265);
    expect(recipe?.computed.dietType).toBe('veg');
    expect(recipe?.computed.allergens).toEqual(['milk']);
    expect(recipe?.computed.costPerServing).toBe(0);
  });

  it('skips a recipe that references an unknown food name', async () => {
    const summary = await importSampleData({
      foods: [],
      portionMeasures: [{ name: '1 katori', grams: 150, measured: true }],
      groceryItems: [],
      recipes: [
        {
          name: 'Ghost Recipe',
          ingredients: [{ foodName: 'Does Not Exist', rawGrams: 100 }],
          mealTypes: ['snack'],
          regions: ['pan_indian'],
          styles: ['home'],
          servingMeasure: { portionMeasureName: '1 katori', quantity: 1 },
        },
      ],
    });

    expect(summary.inserted.recipes).toBe(0);
    expect(summary.skipped).toHaveLength(1);
    expect(summary.skipped[0]?.reason).toMatch(/unknown food name/);
  });
});
