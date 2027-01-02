import fs from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { APPROVE_RECIPES_PRODUCTION_ERROR, SEED_PRODUCTION_ERROR, importSampleData, seedDatabase } from './seed.js';
import { GroceryItemModel } from './models/GroceryItem.js';
import { FoodModel } from './models/Food.js';
import { MealPlanModel } from './models/MealPlan.js';
import { PantryModel } from './models/Pantry.js';
import { PortionMeasureModel } from './models/PortionMeasure.js';
import { RecipeModel } from './models/Recipe.js';
import { UserModel } from './models/User.js';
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
          seasonings: [{ id: 'mustard_seeds', sure: true }],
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
    expect(recipe?.computed.allergens).toEqual(['milk', 'mustard']);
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

function readSampleFile(name: string): unknown[] {
  return JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'data', name), 'utf-8')) as unknown[];
}

function sampleData() {
  return {
    foods: readSampleFile('foods.json'),
    portionMeasures: readSampleFile('portionMeasures.json'),
    groceryItems: readSampleFile('groceryItems.json'),
    recipes: readSampleFile('recipes.json'),
  };
}

describe('importSampleData: the shipped sample data', () => {
  it('imports every food, portion measure, grocery item and recipe with nothing skipped', async () => {
    const summary = await importSampleData(sampleData());
    expect(summary.skipped).toEqual([]);
    expect(summary.inserted).toEqual({ foods: 99, portionMeasures: 8, groceryItems: 99, recipes: 146 });
  });

  it('every grocery item is a mock price, and every food has one', async () => {
    await importSampleData(sampleData());
    const items = await GroceryItemModel.find();
    expect(items).toHaveLength(99);
    expect(items.every((item) => item.priceSource === 'mock')).toBe(true);
    expect(await GroceryItemModel.countDocuments({ priceSource: 'mock' })).toBe(99);
    const foods = await FoodModel.find();
    const priced = new Set(items.flatMap((item) => item.foodIds.map((id) => id.toString())));
    for (const food of foods) expect(priced.has(food._id.toString()), food.name).toBe(true);
  });

  it('rice and atta come in 1 kg and 5 kg packs, at a mock price', async () => {
    await importSampleData(sampleData());
    for (const name of ['Rice', 'Wheat Flour (Atta)']) {
      const food = (await FoodModel.findOne({ name }))!;
      const items = await GroceryItemModel.find({ foodIds: food._id });
      expect(items).toHaveLength(1);
      expect(items[0]!.packSizes.map((p) => p.grams)).toEqual([1000, 5000]);
      expect(items[0]!.priceSource).toBe('mock');
    }
  });

  it('computes a cost for every recipe from the grocery prices', async () => {
    await importSampleData(sampleData());
    const recipes = await RecipeModel.find();
    for (const recipe of recipes) expect(recipe.computed.costPerServing, recipe.name).toBeGreaterThan(0);
    // Raw grams: toor dal 53 g x 12 + onion 20 g x 4 + tomato 20 g x 4 + ghee 8 g x 60 + rice 71 g x 6, all per 100 g
    const dal = await RecipeModel.findOne({ name: 'Dal Tadka with Chawal (Tempered Lentils, Rice)' });
    expect(dal?.computed.costPerServing).toBe(17.02);
  });

  it('food values are raw: dry grains and pulses never have cooked-looking calories', async () => {
    await importSampleData(sampleData());
    const dry = await FoodModel.find({ category: { $in: ['grain', 'pulse'] } });
    expect(dry.length).toBeGreaterThanOrEqual(5);
    // Dry grains and pulses have about 280 to 400 kcal per 100 g. Cooked ones have about 100 to 170.
    for (const food of dry) expect(food.per100g.kcal, food.name).toBeGreaterThan(250);
    expect((await FoodModel.findOne({ name: 'Chicken Breast' }))?.per100g.protein).toBeLessThan(26); // cooked is about 31
  });

  it('foods that change weight when cooked have a yield factor, and stay unverified', async () => {
    await importSampleData(sampleData());
    const foods = await FoodModel.find({ yieldFactor: { $exists: true } });
    expect(Object.fromEntries(foods.map((f) => [f.name, f.yieldFactor]))).toEqual({
      Rice: 2.8, 'Toor Dal': 2.85, 'Moong Dal': 3.3, 'Chickpeas (Chana)': 2.3, 'Chicken Breast': 0.73,
    });
    expect(foods.every((f) => f.verified === false)).toBe(true);
  });

  it('liquids get a density; re-seeding keeps a saved density and does not add one where the file has none', async () => {
    await importSampleData(sampleData());
    const dense = await FoodModel.find({ densityGPerMl: { $exists: true } });
    expect(Object.fromEntries(dense.map((f) => [f.name, f.densityGPerMl]))).toEqual({ Milk: 1.03, Curd: 1.03, 'Mustard Oil': 0.921 });
    await FoodModel.updateOne({ name: 'Milk' }, { densityGPerMl: 1.035 });
    await FoodModel.updateOne({ name: 'Ghee' }, { densityGPerMl: 0.92 });
    await importSampleData(sampleData());
    expect((await FoodModel.findOne({ name: 'Milk' }))?.densityGPerMl).toBe(1.035);
    expect((await FoodModel.findOne({ name: 'Ghee' }))?.densityGPerMl).toBe(0.92);
    expect((await FoodModel.findOne({ name: 'Curd' }))?.localNames).toEqual(['Dahi']);
  });

  it('food sold by the piece or bunch gets an estimated weight; re-seeding keeps an edited one', async () => {
    await importSampleData(sampleData());
    expect((await FoodModel.findOne({ name: 'Banana' }))?.gramsPerPiece).toBe(100);
    expect((await FoodModel.findOne({ name: 'Spinach' }))?.gramsPerBunch).toBe(250);
    expect((await FoodModel.findOne({ name: 'Rice' }))?.gramsPerPiece).toBeUndefined();
    await FoodModel.updateOne({ name: 'Orange' }, { ediblePart: 0.7 });
    await FoodModel.updateOne({ name: 'Banana' }, { gramsPerPiece: 120 });
    await importSampleData(sampleData());
    expect((await FoodModel.findOne({ name: 'Orange' }))?.ediblePart).toBe(0.7);
    expect((await FoodModel.findOne({ name: 'Banana' }))?.gramsPerPiece).toBe(120);
  });

  it('a serving of rice is a normal cooked amount when the yield factor is applied', async () => {
    await importSampleData(sampleData());
    const rice = (await FoodModel.findOne({ name: 'Rice' }))!;
    const recipes = await RecipeModel.find({ 'ingredients.foodId': rice._id });
    expect(recipes).toHaveLength(41);
    const mainRice = new Set((readSampleFile('recipes.json') as { name: string; previousName?: string }[]).filter((r) => r.previousName).map((r) => r.name));
    expect(recipes.filter((r) => mainRice.has(r.name))).toHaveLength(15);
    for (const recipe of recipes) {
      const { rawGrams } = recipe.ingredients.find((i) => i.foodId.equals(rice._id))!;
      const cooked = rawGrams * rice.yieldFactor!;
      // The newer dishes have a smaller side of rice, or only some rice in the batter
      if (mainRice.has(recipe.name)) expect(cooked, recipe.name).toBeGreaterThan(145);
      expect(cooked, recipe.name).toBeLessThan(255);
    }
  });

  it('keeps every recipe in a sensible calorie range, so a day can be built', async () => {
    await importSampleData(sampleData());
    // Plain fruit is small: it goes next to a meal.
    for (const recipe of await RecipeModel.find({ tags: { $nin: ['fruit', 'drink'] } })) {
      const { kcal } = recipe.computed.nutrition;
      expect(kcal, recipe.name).toBeGreaterThanOrEqual(130);
      expect(kcal, recipe.name).toBeLessThanOrEqual(720);
    }
  });

  it('has enough recipes for each slot and every diet', async () => {
    await importSampleData(sampleData());
    const recipes = await RecipeModel.find();
    const inSlot = (slot: string) => recipes.filter((r) => r.mealTypes.includes(slot as never)).length;
    expect(inSlot('breakfast')).toBeGreaterThanOrEqual(16);
    expect(inSlot('lunch')).toBeGreaterThanOrEqual(33);
    expect(inSlot('dinner')).toBeGreaterThanOrEqual(35);
    expect(inSlot('snack')).toBeGreaterThanOrEqual(17);
    for (const diet of ['vegan', 'veg', 'egg', 'nonveg'] as const) {
      expect(recipes.some((r) => r.computed.dietType === diet), diet).toBe(true);
    }
    expect(recipes.filter((r) => r.computed.jainSafe).length).toBeGreaterThanOrEqual(30);
  });

  it('works out diet, Jain and allergen flags from the foods, not by hand', async () => {
    await importSampleData(sampleData());
    const get = (name: string) => RecipeModel.findOne({ name: new RegExp(`^${name}( \\(|$)`) });
    expect((await get('Anda Curry with Chawal'))?.computed.dietType).toBe('egg');
    expect((await get('Chicken Curry with Chawal'))?.computed.dietType).toBe('nonveg');
    expect((await get('Varan Bhaat'))?.computed.jainSafe).toBe(true);
    expect((await get('Aloo Paratha with Dahi'))?.computed.jainSafe).toBe(false); // potato
    expect((await get('Dal Tadka with Chawal'))?.computed.jainSafe).toBe(false); // onion
    expect((await get('Moong Dal with Roti'))?.computed.dietType).toBe('vegan');
    expect((await get('Bhuni Moongphali'))?.computed.allergens).toEqual(['peanut']);
  });

  it('a new import has no steps or time, and importing again keeps the steps and time saved since', async () => {
    await importSampleData(sampleData());
    const dal = (await RecipeModel.findOne({ name: 'Dal Tadka (Tempered Lentils)' }).lean())!;
    expect([dal.steps, dal.cookMinutes]).toEqual([[], null]);
    await RecipeModel.updateOne({ _id: dal._id }, { steps: ['Boil the dal.'], cookMinutes: 25 });
    await importSampleData(sampleData());
    const again = (await RecipeModel.findById(dal._id).lean())!;
    expect([again.steps, again.cookMinutes]).toEqual([['Boil the dal.'], 25]);
  });

  it('a recipe saved under its old name is renamed, and keeps its id', async () => {
    await importSampleData(sampleData());
    const saved = (await RecipeModel.findOneAndUpdate({ name: 'Dal Tadka (Tempered Lentils)' }, { name: 'Dal Tadka' }).lean())!;
    await importSampleData(sampleData());
    expect((await RecipeModel.findById(saved._id).lean())?.name).toBe('Dal Tadka (Tempered Lentils)');
    expect(await RecipeModel.countDocuments()).toBe(146);
  });

  it('imports recipes as draft by default', async () => {
    await importSampleData(sampleData());
    expect(await RecipeModel.countDocuments({ status: 'approved' })).toBe(0);
    expect(await RecipeModel.countDocuments({ status: 'draft' })).toBe(146);
  });
});

describe('importSampleData: the dev-only approveRecipes option', () => {
  it('imports recipes as approved when asked', async () => {
    const summary = await importSampleData(sampleData(), { approveRecipes: true });
    expect(summary.skipped).toEqual([]);
    expect(await RecipeModel.countDocuments({ status: 'approved' })).toBe(146);
    expect(await RecipeModel.countDocuments({ status: 'draft' })).toBe(0);
  });

  it('refuses to run when NODE_ENV=production and imports nothing', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    try {
      await expect(importSampleData(sampleData(), { approveRecipes: true })).rejects.toThrow(APPROVE_RECIPES_PRODUCTION_ERROR);
      expect(await RecipeModel.countDocuments()).toBe(0);
      expect(await FoodModel.countDocuments()).toBe(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('is not needed in production for a normal import (draft)', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    try {
      const summary = await importSampleData(sampleData());
      expect(summary.inserted.recipes).toBe(146);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('seedDatabase', () => {
  const seed = (log: (line: string) => void = () => undefined) => seedDatabase(sampleData(), {}, log);
  const itemFor = async (foodName: string) => (await GroceryItemModel.findOne({ foodIds: (await FoodModel.findOne({ name: foodName }))!._id }).lean())!;

  const everything = async () => JSON.stringify(await Promise.all([FoodModel, GroceryItemModel, PortionMeasureModel, RecipeModel].map((m) => m.collection.find().sort({ _id: 1 }).toArray())));

  it('refuses when a price, pack and check date were saved by hand, also after a rename, and changes nothing', async () => {
    await seed();
    const { _id } = await itemFor('Toor Dal');
    await GroceryItemModel.updateOne({ _id }, {
      name: 'Toor Dal 2 kg Pack', packSizes: [{ label: '2 kg', grams: 2000, amount: 2, unit: 'kg', priceInr: 310 }], pricePer100g: 15.5, priceSource: 'manual', priceCheckedAt: new Date('2026-12-30T06:00:00Z'),
    });
    const before = await everything();
    await expect(seed()).rejects.toThrow('grocery items saved by hand: 1)');
    expect(await everything()).toBe(before);
    expect((await itemFor('Toor Dal'))._id).toEqual(_id); // still linked to the food
    expect(await GroceryItemModel.countDocuments()).toBe(99);
    expect(await FoodModel.countDocuments()).toBe(99);
  });

  it('refuses when an item was added by hand, also with a sample price or a food of its own, and changes nothing', async () => {
    await seed();
    const ragi = await FoodModel.create({ name: 'Ragi', category: 'grain', per100g: { kcal: 320, protein: 7, carbs: 67, fat: 2, fibre: 11 }, dietType: 'vegan' });
    const base = { packSizes: [{ label: '1 kg', grams: 1000 }], shelfLifeDays: 90, pricePer100g: 7 };
    await GroceryItemModel.create([{ ...base, name: 'My Ragi', foodIds: [ragi._id], priceSource: 'mock' }, { ...base, name: 'My Salt', foodIds: [], priceSource: 'manual' }]);
    const mine = () => GroceryItemModel.find({ name: /^My / }).sort({ name: 1 }).lean();
    const before = await everything();
    await expect(seed()).rejects.toThrow('grocery items saved by hand: 2)');
    expect(await mine()).toHaveLength(2);
    expect(await everything()).toBe(before);
    expect(await FoodModel.exists({ _id: ragi._id })).not.toBeNull();
    expect(await GroceryItemModel.countDocuments()).toBe(101);
  });

  it.each([
    ['users', UserModel], ['plans', MealPlanModel], ['home food lists', PantryModel],
  ])('refuses when there are %s, before it deletes anything, and points to update-recipes', async (what, model) => {
    await seed();
    await model.collection.insertOne({ mock: true });
    const before = await everything();
    await expect(seed()).rejects.toThrow(new RegExp(`in use \\(${what}: 1\\).*update-recipes`));
    await expect(seedDatabase(sampleData(), { approveRecipes: true }, () => undefined)).rejects.toThrow('Refusing to seed');
    expect(await everything()).toBe(before);
    expect(await model.countDocuments()).toBe(1);
  });

  it('puts samples back to the values of the file', async () => {
    await seed();
    const { _id, pricePer100g } = await itemFor('Rice');
    await GroceryItemModel.updateOne({ _id }, { pricePer100g: 99 });
    await seed();
    expect(await itemFor('Rice')).toMatchObject({ pricePer100g, priceSource: 'mock' });
    expect(await GroceryItemModel.countDocuments()).toBe(99);
  });

  it('says the database name before it writes', async () => {
    const lines: string[] = [];
    const remove = vi.spyOn(GroceryItemModel, 'deleteMany').mockImplementation(() => {
      throw new Error(`first write after: ${lines.join()}`);
    });
    try {
      await expect(seed((line) => lines.push(line))).rejects.toThrow(`first write after: Database: ${GroceryItemModel.db.name}`);
    } finally {
      remove.mockRestore();
    }
  });

  it('is refused in production, and nothing changes', async () => {
    await seed();
    await GroceryItemModel.updateOne({ name: /^Rice 1kg/ }, { pricePer100g: 99 });
    const all = async () => JSON.stringify([await FoodModel.find().lean(), await GroceryItemModel.find().lean(), await RecipeModel.find().lean()]);
    const before = await all();
    vi.stubEnv('NODE_ENV', 'production');
    try {
      await expect(seed()).rejects.toThrow(SEED_PRODUCTION_ERROR);
    } finally {
      vi.unstubAllEnvs();
    }
    expect(await all()).toBe(before);
  });
});

describe('importSampleData: grocery item price source', () => {
  it('a row without priceSource is saved as manual', async () => {
    await importSampleData({
      foods: [{ name: 'Rice', category: 'grain', per100g: { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3, fibre: 0.4 }, dietType: 'vegan' }],
      portionMeasures: [],
      groceryItems: [{ name: 'Rice 5kg Pack', foodIds: ['Rice'], packSizes: [{ label: '5kg', grams: 5000 }], shelfLifeDays: 365, pricePer100g: 6 }],
      recipes: [],
    });
    expect((await GroceryItemModel.findOne({ name: 'Rice 5kg Pack' }))?.priceSource).toBe('manual');
  });

  it('skips a grocery item with an unknown priceSource', async () => {
    const summary = await importSampleData({
      foods: [],
      portionMeasures: [],
      groceryItems: [{ name: 'Mystery', foodIds: [], packSizes: [{ label: '1kg', grams: 1000 }], shelfLifeDays: 30, pricePer100g: 5, priceSource: 'guess' }],
      recipes: [],
    });
    expect(summary.inserted.groceryItems).toBe(0);
    expect(summary.skipped[0]?.reason).toContain('priceSource');
  });
});
