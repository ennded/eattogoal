import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { CHECK_PLAN_CALORIE_TOLERANCE_PERCENT, CHECK_PLAN_PROTEIN_MIN_PERCENT, groceryItemInputSchema } from '@eat2goal/shared';
import { createApp } from '../../app.js';
import { FoodModel } from '../../models/Food.js';
import { GroceryItemModel } from '../../models/GroceryItem.js';
import { MealHistoryModel } from '../../models/MealHistory.js';
import { MealPlanModel } from '../../models/MealPlan.js';
import { PortionMeasureModel } from '../../models/PortionMeasure.js';
import { ProfileModel } from '../../models/Profile.js';
import { RecipeModel } from '../../models/Recipe.js';
import { UserModel } from '../../models/User.js';
import { readDataFile } from '../../scripts/checkRecipes.js';
import { importSampleData } from '../../seed.js';
import { MockGoalParser } from '../../services/goal/GoalParser.js';
import { ConsoleSmsProvider } from '../../services/sms/SmsProvider.js';
import { startMongoMemory, stopMongoMemory } from '../../test/mongoMemory.js';
import { signAccessToken } from '../auth/jwtUtils.js';

// Everyday fruits: the sample data, and a week with fruit from a new plan to its grocery list. Made-up users only.

// A new plan has a random seed. Here it is always the same one, so every run checks the same weeks. In a few random weeks
// only one fruit fits on two days in a row, which is allowed (see addFruit.test.ts), and the checks below would fail by chance.
vi.mock('node:crypto', async (original) => ({ ...(await original<typeof import('node:crypto')>()), randomInt: () => 20260615 }));

const JWT_SECRET = 'test-jwt-secret-32-characters-long!!';
const MONDAY = '2026-06-15';
const NAMES = ['Guava', 'Papaya', 'Apple', 'Orange', 'Watermelon'];
const now = new Date(`${MONDAY}T06:00:00Z`);
let app: ReturnType<typeof createApp>;
let phone = 0;
/** Recipe id -> fruit. */
let fruits: Map<string, { name: string; foodId: string; rawGrams: number; ediblePart: number }>;

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

beforeAll(async () => {
  await startMongoMemory();
  await importSampleData(
    { foods: await readDataFile('foods'), portionMeasures: await readDataFile('portionMeasures'), groceryItems: await readDataFile('groceryItems'), recipes: await readDataFile('recipes') },
    { approveRecipes: true },
  );
  await Promise.all([MealPlanModel.init(), MealHistoryModel.init()]);
  const foods = new Map((await FoodModel.find({ name: { $in: NAMES } }).lean()).map((f) => [f._id.toString(), f]));
  fruits = new Map(
    (await RecipeModel.find({ tags: 'fruit' }).lean()).map((r) => {
      const { foodId, rawGrams } = r.ingredients[0]!;
      const food = foods.get(foodId.toString())!;
      return [r._id.toString(), { name: food.name, foodId: foodId.toString(), rawGrams, ediblePart: food.ediblePart! }];
    }),
  );
}, 300_000);
afterAll(stopMongoMemory);
beforeEach(() => {
  app = createApp({
    webOrigin: 'http://localhost:5173', logger: pino({ level: 'silent' }), isProduction: false, jwtSecret: JWT_SECRET, jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!',
    otpSecret: 'test-otp-secret-16c', smsProvider: new ConsoleSmsProvider(), goalParser: new MockGoalParser(), healthEncryptionKey: 'a'.repeat(64), now: () => now,
  });
});
afterEach(async () => {
  await RecipeModel.updateMany({ tags: 'fruit' }, { status: 'approved' });
  await Promise.all([UserModel, ProfileModel, MealPlanModel, MealHistoryModel].map((m) => (m as typeof UserModel).deleteMany({})));
});

async function newUser(extra: Record<string, unknown> = {}) {
  const user = await UserModel.create({ phone: `+91880${String(++phone).padStart(7, '0')}`, role: 'user', tokenVersion: 0 });
  await ProfileModel.create({
    userId: user._id, mainGoal: 'eat_healthy', addOns: [], age: 30, sex: 'female', heightCm: 160, weightKg: 60, activityLevel: 'light', workoutDaysPerWeek: 2, dietType: 'veg',
    allergens: [], dislikes: [], foodStyle: 'home', region: 'north_indian', weeklyBudgetInr: 3000, householdSize: 1, treatMealsPerWeek: 0, healthEligible: true, dataProcessingConsent: true,
    aboutYouComplete: true, targets: { calcVersion: '1.0.0', calories: 1800, protein: 70, fat: 50, carbs: 268, bmr: 1300, tdee: 1800 }, ...extra,
  });
  const token = signAccessToken(user._id.toString(), 'user', JWT_SECRET);
  return async (method: 'get' | 'post', path: string, body: object = {}): Promise<Json> => {
    const call = request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`);
    const response = await (method === 'post' ? call.send(body) : call);
    expect(response.status, JSON.stringify(response.body)).toBeLessThan(300);
    return response.body;
  };
}
const fruitsOf = (plan: Json): Json[] => plan.days.flatMap((d: Json) => d.meals.filter((m: Json) => m.isAdded).map((m: Json) => ({ ...m, date: d.date })));

describe('the fruit data', () => {
  it('has the USDA values with the source id, the edible part, and is not verified', async () => {
    const rows = await FoodModel.find({ name: { $in: NAMES } }).lean();
    const short = Object.fromEntries(rows.map((f) => [f.name, [f.per100g.kcal, f.per100g.protein, f.per100g.carbs, f.per100g.fat, f.per100g.fibre, f.ediblePart, f.gramsPerPiece, /FDC (\d+)/.exec(f.source)?.[1]]]));
    expect(short).toEqual({
      Guava: [68, 2.55, 14.32, 0.95, 5.4, 0.78, 150, '173044'],
      Papaya: [43, 0.47, 10.82, 0.26, 1.7, 0.66, undefined, '169926'],
      Apple: [52, 0.26, 13.81, 0.17, 2.4, 0.84, 178, '171688'],
      Orange: [47, 0.94, 11.75, 0.12, 2.4, 0.72, 182, '169097'],
      Watermelon: [30, 0.61, 7.55, 0.15, 0.4, 0.53, undefined, '167765'],
    });
    for (const f of rows) expect(f).toMatchObject({ category: 'fruit', verified: false, dietType: 'vegan', jainSafe: true, allergens: [] });
  });

  it('each fruit is one plain dish for a snack or breakfast: no juice, no sugar', async () => {
    const rows = await RecipeModel.find({ tags: 'fruit' }).lean();
    expect(rows).toHaveLength(5);
    for (const r of rows) {
      expect(r.mealTypes, r.name).toEqual(['snack', 'breakfast']);
      expect(r.ingredients, r.name).toHaveLength(1);
      expect(r.name).not.toMatch(/juice|ras\b/i);
    }
  });

  it('the shop sells apple, orange and guava by the whole piece, at sample prices, and the cost counts the peel', async () => {
    for (const [id, { name, foodId, rawGrams, ediblePart }] of fruits) {
      const item = (await GroceryItemModel.findOne({ foodIds: foodId }).lean())!;
      expect(groceryItemInputSchema.shape.priceSource.parse(item.priceSource)).toBe('mock');
      const piece = (await FoodModel.findById(foodId).lean())!.gramsPerPiece;
      if (piece) expect(item.packSizes.map((p) => [p.label, p.grams]), name).toEqual([['1 piece', piece]]);
      if (piece) expect(rawGrams / ediblePart, name).toBeLessThanOrEqual(piece + 0.05);
      const recipe = (await RecipeModel.findById(id).lean())!;
      expect(recipe.computed.costPerServing, name).toBeCloseTo((rawGrams / ediblePart / 100) * item.pricePer100g, 1);
    }
  });
});

describe('a week with fruit', () => {
  it('has at most one added fruit a day, never the same on two days in a row, and buys it with peel in whole pieces', async () => {
    const call = await newUser({ householdSize: 2 });
    const plan = await call('post', '/plans');
    const added = fruitsOf(plan);
    expect(added.length).toBeGreaterThanOrEqual(5);
    expect(new Set(added.map((m) => m.date)).size).toBe(added.length);
    added.forEach((m, i) => {
      expect(fruits.has(m.recipeId)).toBe(true);
      expect(['snack', 'breakfast']).toContain(m.slot);
      expect(m.homeMeasure).toMatch(/^(1 (apple|orange|guava)|\S+ bowl (papaya|watermelon)) \(\d+ g to eat\)$/);
      const next = added[i + 1];
      if (next && Date.parse(next.date) - Date.parse(m.date) === 86_400_000) expect(next.recipeId).not.toBe(m.recipeId);
    });
    await call('post', `/plans/${plan.id}/approve`);
    const { items } = await call('get', `/plans/${plan.id}/grocery-list`);
    for (const { name, foodId, rawGrams, ediblePart } of fruits.values()) {
      const eaten = added.filter((m) => fruits.get(m.recipeId)!.foodId === foodId).reduce((sum, m) => sum + m.portion * rawGrams, 0);
      if (eaten === 0) continue;
      const line = items.find((i: Json) => i.foodId === foodId);
      expect(line.neededGrams, name).toBeCloseTo((2 * eaten) / ediblePart, 0);
      if (['Apple', 'Orange', 'Guava'].includes(name)) expect(line.packs.map((p: Json) => [p.label, p.count]), name).toEqual([['1 piece', 2 * added.filter((m) => fruits.get(m.recipeId)!.foodId === foodId).length]]);
    }
  });

  it('a removed fruit stays removed after swaps, approving and swaps of the approved plan', async () => {
    const call = await newUser();
    const plan = await call('post', '/plans');
    const gone = fruitsOf(plan).find((m) => m.date > MONDAY)!;
    const others = fruitsOf(plan).filter((m) => m.date !== gone.date).map((m) => [m.date, m.recipeId]);
    const check = (body: Json) => expect(fruitsOf(body).map((m) => [m.date, m.recipeId])).toEqual(others);
    check(await call('post', `/plans/${plan.id}/dishes/remove`, { date: gone.date, slot: gone.slot, recipeId: gone.recipeId }));
    for (const slot of ['breakfast', 'lunch', 'snack']) check(await call('post', `/plans/${plan.id}/swap`, { date: gone.date, slot }));
    await call('post', `/plans/${plan.id}/approve`);
    check((await call('get', '/plans/current')) as Json);
    check(await call('post', `/plans/${plan.id}/swap`, { date: gone.date, slot: 'dinner' }));
  });

  it.each(['draft', 'approved'])('no dish fits with the fruit, %s plan: the fruit goes, and Undo brings back the meal and the fruit', async (status) => {
    const call = await newUser();
    let plan = await call('post', '/plans');
    if (status === 'approved') plan = await call('post', `/plans/${plan.id}/approve`);
    const mainOf = (day: Json): Json => day.meals.find((m: Json) => m.slot === 'lunch' && m.kind === 'recipe' && !m.isAdded);
    // A made-up lunch, one whole piece, with just enough fat for a day without the fruit.
    const fatFor = (day: Json) => {
      const eaten = day.meals.filter((m: Json) => m.isAdded).reduce((sum: Json, m: Json) => ({ kcal: sum.kcal + m.kcal, fat: sum.fat + m.fat }), { kcal: 0, fat: 0 });
      return (0.2005 * (day.totals.kcal - eaten.kcal)) / 9 - (day.totals.fat - eaten.fat - mainOf(day).fat);
    };
    // The week is random. The fruit only goes when the day passes without it, so its calories and protein have to be enough too.
    const passesWithoutFruit = (day: Json) => {
      const without = (key: 'kcal' | 'protein') => day.meals.filter((m: Json) => m.isAdded).reduce((left: number, m: Json) => left - m[key], day.totals[key]);
      return without('kcal') >= 1800 * (1 - CHECK_PLAN_CALORIE_TOLERANCE_PERCENT) && without('protein') >= 70 * CHECK_PLAN_PROTEIN_MIN_PERCENT + 0.1;
    };
    const day = plan.days.find((d: Json) => d.date > MONDAY && d.meals.some((m: Json) => m.isAdded) && fatFor(d) > 0 && passesWithoutFruit(d));
    expect(day, 'a day that passes without its fruit').toBeDefined();
    const lunch = mainOf(day);
    const { _id, ...model } = (await RecipeModel.findById(lunch.recipeId).lean())!;
    void _id;
    const { kcal, protein, carbs } = lunch;
    const piece = (await PortionMeasureModel.findOne({ name: '1 piece' }).lean())!;
    const lean = await RecipeModel.create({ ...model, name: 'Test lean lunch', servingMeasure: { portionMeasureId: piece._id, quantity: 1 }, sameDish: undefined, computed: { ...model.computed, nutrition: { ...model.computed.nutrition, kcal, protein, carbs, fat: fatFor(day) } } });
    try {
      const saved = async () => {
        const { days, summary, swappedAway, grocery } = (await MealPlanModel.findById(plan.id).lean())!;
        return JSON.stringify([days, summary, swappedAway, grocery?.needs]);
      };
      const before = [await saved(), JSON.stringify(plan.days)];
      const changed = await call('post', `/plans/${plan.id}/swap`, { date: day.date, slot: 'lunch', recipeId: lean.id });
      const now = changed.days.find((d: Json) => d.date === day.date);
      expect(mainOf(now).name).toContain('Test lean lunch');
      expect(now.meals.some((m: Json) => m.isAdded)).toBe(false);
      const row = (await MealPlanModel.findById(plan.id).lean())!.days.find((d) => d.date.toISOString().startsWith(day.date))!;
      expect([row.checkPassed, row.failedRules]).toEqual([true, []]);
      const others = (days: Json[]) => days.filter((d) => d.date !== day.date);
      expect(others(changed.days)).toEqual(others(plan.days));

      const undone = await call('post', `/plans/${plan.id}/undo`, { undoId: changed.undoId });
      expect([await saved(), JSON.stringify(undone.days)]).toEqual(before);
      expect(fruitsOf(undone).some((m) => m.date === day.date)).toBe(true);
    } finally {
      await RecipeModel.deleteOne({ _id: lean._id });
    }
  });

  it('"I avoid" a fruit: it is never in the week', async () => {
    const guava = [...fruits.values()].find((f) => f.name === 'Guava')!;
    const plan = await (await newUser({ avoidFoodIds: [guava.foodId] }))('post', '/plans');
    expect(fruitsOf(plan).length).toBeGreaterThan(0);
    expect(fruitsOf(plan).some((m) => fruits.get(m.recipeId)!.name === 'Guava')).toBe(false);
  });

  it('a plan and grocery list from before the fruits stay exactly the same', async () => {
    await RecipeModel.updateMany({ tags: 'fruit' }, { status: 'draft' });
    const call = await newUser();
    const plan = await call('post', '/plans');
    expect(fruitsOf(plan)).toEqual([]);
    const draftPreview = await call('get', `/plans/${plan.id}/grocery-preview`);
    const draftUser = await newUser();
    const draft = await draftUser('post', '/plans');
    await call('post', `/plans/${plan.id}/approve`);
    const read = async () => JSON.stringify([await call('get', '/plans/current'), await call('get', `/plans/${plan.id}/grocery-list`), await MealPlanModel.find().lean()]);
    const before = await read();
    await RecipeModel.updateMany({ tags: 'fruit' }, { status: 'approved' });
    expect(await read()).toBe(before);
    expect((await call('get', `/plans/${plan.id}/grocery-list`)).totalCostInr).toBe(draftPreview.totalCostInr);
    await draftUser('post', `/plans/${draft.id}/approve`);
    expect(fruitsOf(await draftUser('get', '/plans/current'))).toEqual([]);
  });
});
