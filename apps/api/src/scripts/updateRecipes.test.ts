import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import { FoodModel } from '../models/Food.js';
import { GroceryItemModel } from '../models/GroceryItem.js';
import { PortionMeasureModel } from '../models/PortionMeasure.js';
import { RecipeModel } from '../models/Recipe.js';
import { importSampleData } from '../seed.js';
import { clearMongoCollections, startMongoMemory, stopMongoMemory } from '../test/mongoMemory.js';
import { readDataFile } from './checkRecipes.js';
import { MealPlanModel } from '../models/MealPlan.js';
import { ProfileModel } from '../models/Profile.js';
import { savedPlanEffects, updateRecipes, type UpdateData } from './updateRecipes.js';

const food = (name: string, extra: object = {}) => ({ name, category: 'pulse', per100g: { kcal: 340, protein: 20, carbs: 60, fat: 2, fibre: 10 }, dietType: 'vegan', jainSafe: true, allergens: [], ...extra });
const recipe = (name: string, foods: string[], extra: object = {}) => ({
  name, ingredients: foods.map((foodName) => ({ foodName, rawGrams: 50 })), mealTypes: ['lunch'], regions: ['pan_indian'], styles: ['home'], servingMeasure: { portionMeasureName: '1 katori', quantity: 1 }, ...extra,
});
const oil = food('Mustard Oil', { category: 'fat_oil', per100g: { kcal: 884, protein: 0, carbs: 0, fat: 100, fibre: 0 } });
const curd = food('Curd', { category: 'dairy', dietType: 'veg', allergens: ['milk'], per100g: { kcal: 60, protein: 3.5, carbs: 4.7, fat: 3.3, fibre: 0 } });

const DATA = {
  foods: [food('Toor Dal', { displayName: 'Toor Dal (Pigeon Peas)' }), { ...oil, allergens: ['mustard'] }, curd, food('Rajma')],
  groceryItems: [{ name: 'Rajma', foodIds: ['Rajma'], packSizes: [{ label: '500 g', grams: 500 }], shelfLifeDays: 180, pricePer100g: 15, priceSource: 'mock' }],
  recipes: [
    recipe('Dal Tadka (Tempered Lentils)', ['Toor Dal', 'Mustard Oil'], { previousName: 'Dal Tadka', seasonings: [{ id: 'hing', sure: false }] }),
    recipe('Dal Dahi (Lentils, Curd)', ['Toor Dal', 'Curd'], { previousName: 'Dal Curd', seasonings: [] }),
    recipe('Gone (Deleted)', ['Toor Dal'], { previousName: 'Gone', seasonings: [] }),
    recipe('Rajma', ['Rajma'], { seasonings: [{ id: 'mustard_seeds', sure: true }], status: 'approved' }),
  ],
} as unknown as UpdateData;

beforeAll(startMongoMemory, 300_000);
afterEach(clearMongoCollections);
afterAll(stopMongoMemory);

/** A database from before this feature: old names, no masala, mustard oil without its allergen, wrong Jain flag. */
beforeEach(async () => {
  await importSampleData(
    { foods: [food('Toor Dal'), oil, curd], portionMeasures: [{ name: '1 katori', grams: 150, measured: true }], groceryItems: [], recipes: [recipe('Dal Tadka', ['Toor Dal', 'Mustard Oil']), recipe('Dal Curd', ['Toor Dal', 'Curd'])] },
    { approveRecipes: true },
  );
  await RecipeModel.collection.updateMany({}, { $unset: { seasonings: '' }, $set: { 'computed.allergens': [], 'computed.jainSafe': true, steps: ['My own step'] } });
  await FoodModel.updateOne({ name: 'Toor Dal' }, { 'per100g.protein': 21.5 }); // corrected by an admin
});

const everything = async () => JSON.stringify([await FoodModel.find().sort({ _id: 1 }).lean(), await RecipeModel.find().sort({ _id: 1 }).lean(), await GroceryItemModel.find().lean()]);

describe('updateRecipes', () => {
  it('never touches a price, pack or check date saved by hand, also after a rename', async () => {
    const data = { foods: await readDataFile('foods'), groceryItems: await readDataFile('groceryItems'), portionMeasures: await readDataFile('portionMeasures'), recipes: [] } as unknown as UpdateData;
    await updateRecipes(data, true);
    const dal = (await FoodModel.findOne({ name: 'Toor Dal' }).lean())!;
    await GroceryItemModel.updateOne({ foodIds: dal._id }, {
      name: 'Toor Dal 2 kg Pack', packSizes: [{ label: '2 kg', grams: 2000, amount: 2, unit: 'kg', priceInr: 310 }], pricePer100g: 15.5, priceSource: 'manual', priceCheckedAt: new Date('2026-12-30T06:00:00Z'),
    });
    const before = await GroceryItemModel.find().sort({ _id: 1 }).lean();
    await updateRecipes(data, true);
    expect(await GroceryItemModel.find().sort({ _id: 1 }).lean()).toEqual(before);
  });

  it('a preview lists the changes and writes nothing', async () => {
    const before = await everything();
    const { report, counts } = await updateRecipes(DATA, false);
    expect(counts).toEqual({ new: 1, changed: 2, unchanged: 0, skipped: 1, removed: 0, onlyInDatabase: 0 });
    expect(await everything()).toBe(before);
    expect(report).toContain('Food Rajma: would be added');
    expect(report).toContain('Recipe Rajma: would be added as draft');
    expect(report.find((l) => l.startsWith('Recipe Dal Tadka:'))).toMatch(/would change: renamed to "Dal Tadka \(Tempered Lentils\)"; masala recorded: hing \(not sure\)/);
  });

  it('saving keeps ids, status, grams, steps and food values, and adds new dishes as draft', async () => {
    const [tadka, dahi] = [(await RecipeModel.findOne({ name: 'Dal Tadka' }).lean())!, (await RecipeModel.findOne({ name: 'Dal Curd' }).lean())!];
    const { report } = await updateRecipes(DATA, true);

    const newTadka = (await RecipeModel.findById(tadka._id).lean())!;
    expect(newTadka).toMatchObject({ name: 'Dal Tadka (Tempered Lentils)', status: 'approved', steps: ['My own step'], ingredients: tadka.ingredients });
    expect(newTadka.computed.allergens).toEqual(['gluten', 'mustard']); // hing, mustard oil
    const newDahi = (await RecipeModel.findById(dahi._id).lean())!;
    expect(newDahi.computed.jainSafe).toBe(false); // curd with dal
    expect(newDahi.computed.nutrition.protein).toBeCloseTo((21.5 + 3.5) / 2, 1); // the admin's value is used

    expect((await FoodModel.findOne({ name: 'Toor Dal' }).lean())).toMatchObject({ displayName: 'Toor Dal (Pigeon Peas)', per100g: { protein: 21.5 } });
    expect((await FoodModel.findOne({ name: 'Mustard Oil' }).lean())!.allergens).toEqual(['mustard']);
    expect(report).toContain('Food Toor Dal: protein differ from the file, kept as saved');

    const added = (await RecipeModel.findOne({ name: 'Rajma' }).lean())!;
    expect(added.status).toBe('draft'); // also when the file says approved
    expect(added.computed.allergens).toEqual(['mustard']);
    expect(added.computed.costPerServing).toBe(7.5);
    expect(await RecipeModel.countDocuments()).toBe(3); // the deleted dish did not come back
    expect(report).toContain('Recipe Gone: not found, skipped');
  });

  it('links versions of the same dish on saved recipes, and adds a home recipe with its side and source', async () => {
    const source = { name: 'Mock kitchen', url: 'https://example.com/dal' };
    const data = {
      ...DATA,
      recipes: [
        ...DATA.recipes.map((r) => (r.previousName === 'Dal Tadka' ? { ...r, sameDish: 'dal-tadka' } : r)),
        recipe('Dal Tadka Home (Dal)', ['Toor Dal'], { seasonings: [], mainSide: 'rice', sameDish: 'dal-tadka', source, optionalItems: ['Cream'], plainOil: true }),
      ],
    } as unknown as UpdateData;
    expect((await updateRecipes(data, false)).report.join('\n')).toContain('linked as the same dish: dal-tadka');
    await updateRecipes(data, true);
    expect((await RecipeModel.findOne({ name: 'Dal Tadka (Tempered Lentils)' }).lean())).toMatchObject({ sameDish: 'dal-tadka', status: 'approved' });
    expect((await RecipeModel.findOne({ name: 'Dal Tadka Home (Dal)' }).lean())).toMatchObject({ status: 'draft', mainSide: 'rice', sameDish: 'dal-tadka', source, optionalItems: ['Cream'], plainOil: true });

    // The side changes later: also on a saved home recipe. The meals change only while it is a draft.
    const later = (mainSide: string, mealTypes: string[]) => ({ ...data, recipes: data.recipes.map((r) => (r.name === 'Dal Tadka Home (Dal)' ? { ...r, mainSide, mealTypes } : r)) }) as unknown as UpdateData;
    const home = async () => (await RecipeModel.findOne({ name: 'Dal Tadka Home (Dal)' }).lean())!;
    await updateRecipes(later('roti', ['breakfast', 'lunch']), true);
    expect(await home()).toMatchObject({ mainSide: 'roti', mealTypes: ['breakfast', 'lunch'], status: 'draft' });
    await RecipeModel.updateOne({ name: 'Dal Tadka Home (Dal)' }, { status: 'approved' });
    await updateRecipes(later('poli', ['dinner']), true);
    expect(await home()).toMatchObject({ mainSide: 'poli', mealTypes: ['breakfast', 'lunch'], status: 'approved' });
  });

  it('keeps masala and names a person set, and a second run changes nothing', async () => {
    await RecipeModel.updateOne({ name: 'Dal Tadka' }, { seasonings: [{ id: 'sesame_seeds', sure: true }] });
    await FoodModel.updateOne({ name: 'Toor Dal' }, { displayName: 'Arhar Dal' });
    await updateRecipes(DATA, true);
    expect((await RecipeModel.findOne({ name: 'Dal Tadka (Tempered Lentils)' }).lean())!.computed.allergens).toEqual(['mustard', 'sesame']);
    expect((await FoodModel.findOne({ name: 'Toor Dal' }).lean())!.displayName).toBe('Arhar Dal');
    const after = await everything();
    const { report: again } = await updateRecipes(DATA, true);
    expect(await everything()).toBe(after);
    expect(again.filter((l) => !/kept as saved|not found, skipped/.test(l))).toEqual([]);
  });

  it('hides a dish the file hides, keeps its status, and never overrules an admin', async () => {
    const data = { ...DATA, recipes: DATA.recipes.map((r) => (r.previousName === 'Dal Tadka' || r.previousName === 'Dal Curd' ? { ...r, hidden: true } : r)) };
    await RecipeModel.updateOne({ name: 'Dal Curd' }, { hidden: false }); // an admin wants this one
    const before = await everything();
    const { report } = await updateRecipes(data, false);
    expect(report.filter((l) => l.includes('hidden: not planned or suggested any more')).map((l) => l.split(':')[0])).toEqual(['Recipe Dal Tadka']);
    expect(await everything()).toBe(before);

    await updateRecipes(data, true);
    expect(await RecipeModel.findOne({ name: 'Dal Tadka (Tempered Lentils)' }).lean()).toMatchObject({ hidden: true, status: 'approved' });
    expect((await RecipeModel.find({ hidden: true })).length).toBe(1);
  });

  it('counts what it means for saved plans, without naming a user', async () => {
    const meal = async (name: string) => ({ slot: 'lunch', kind: 'recipe', recipeId: (await RecipeModel.findOne({ name }))!._id, name });
    const today = new Date('2026-06-15T00:00:00Z');
    const plan = async (allergens: string[], dietType: string, name: string, weekStart = today) => {
      const userId = new Types.ObjectId();
      await ProfileModel.collection.insertOne({ userId, dietType, allergens });
      await MealPlanModel.collection.insertOne({ userId, weekStart, status: 'approved', days: [{ date: weekStart, meals: [await meal(name)] }] });
    };
    await plan(['gluten'], 'veg', 'Dal Tadka'); // hing only: fits, made without hing
    await plan(['mustard'], 'veg', 'Dal Tadka'); // mustard oil: does not fit
    await plan([], 'jain', 'Dal Curd'); // curd with dal: does not fit
    await plan([], 'veg', 'Dal Curd', new Date('2026-05-01T00:00:00Z')); // over
    const before = JSON.stringify(await MealPlanModel.find().lean());
    const lines = await savedPlanEffects(await updateRecipes(DATA, false), today);
    expect(lines).toEqual([
      'Saved plans: 4 (3 for this week or later)',
      '  with a dish that changes: 3 (their saved names, numbers and grocery lists stay the same)',
      '  with a dish that does not fit its user after the update: 2',
      '  dishes in these plans that no longer exist: 0',
      '  Dal Dahi (Lentils, Curd): does not fit the jain diet',
      '  Dal Tadka (Tempered Lentils): has or may have mustard',
    ]);
    expect(JSON.stringify(await MealPlanModel.find().lean())).toBe(before);
  });

  it('adds a missing portion measure for a new dish, and never changes a saved one', async () => {
    const data = { ...DATA, portionMeasures: [{ name: '1 katori', grams: 999 }, { name: '1 piece', grams: 150 }], recipes: [recipe('Guava', ['Rajma'], { servingMeasure: { portionMeasureName: '1 piece', quantity: 1 }, seasonings: [] })] } as unknown as UpdateData;
    const preview = await updateRecipes(data, false);
    expect(preview.report).toEqual(expect.arrayContaining(['Portion measure 1 piece: would be added', 'Recipe Guava: would be added as draft']));
    expect(await PortionMeasureModel.countDocuments()).toBe(1);
    await updateRecipes(data, true);
    const piece = (await PortionMeasureModel.findOne({ name: '1 piece' }))!;
    expect(await RecipeModel.findOne({ name: 'Guava' })).toMatchObject({ status: 'draft', servingMeasure: { portionMeasureId: piece._id } });
    expect((await PortionMeasureModel.findOne({ name: '1 katori' }))?.grams).toBe(150);
  });

  it('has nothing to do on a database made from the real files', async () => {
    await clearMongoCollections();
    const data = { foods: await readDataFile('foods'), groceryItems: await readDataFile('groceryItems'), portionMeasures: await readDataFile('portionMeasures'), recipes: await readDataFile('recipes') } as UpdateData;
    await importSampleData({ ...data, portionMeasures: data.portionMeasures! });
    expect((await updateRecipes(data, true)).report).toEqual([]);
  }, 60_000);
});
