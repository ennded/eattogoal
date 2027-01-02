import { readFile } from 'node:fs/promises';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import {
  HOME_MEASURES,
  MAX_OWN_DISHES,
  currentPlanResponseSchema,
  ownDishCopySchema,
  ownDishListSchema,
  ownDishNumbersSchema,
  ownDishResponseSchema,
  planDishesResponseSchema,
  recipeDetailResponseSchema,
  type Masala,
} from '@eat2goal/shared';
import { createApp } from '../../app.js';
import { FoodModel } from '../../models/Food.js';
import { GroceryItemModel } from '../../models/GroceryItem.js';
import { MealHistoryModel } from '../../models/MealHistory.js';
import { MealPlanModel } from '../../models/MealPlan.js';
import { OwnDishModel } from '../../models/OwnDish.js';
import { ProfileModel } from '../../models/Profile.js';
import { RecipeModel } from '../../models/Recipe.js';
import { UserModel } from '../../models/User.js';
import { importSampleData } from '../../seed.js';
import { MockGoalParser } from '../../services/goal/GoalParser.js';
import { updateProfile } from '../../services/profile/profileStore.js';
import { ConsoleSmsProvider } from '../../services/sms/SmsProvider.js';
import { startMongoMemory, stopMongoMemory } from '../../test/mongoMemory.js';
import { recomputeRecipeCosts, recomputeRecipesUsingFood } from '../admin/recipeComputation.js';
import { signAccessToken } from '../auth/jwtUtils.js';

// A user's own dishes. Made-up users and sample foods only.

const JWT_SECRET = 'test-jwt-secret-32-characters-long!!';
const MONDAY = '2026-06-15';
const TUESDAY = '2026-06-16';
const WEDNESDAY = '2026-06-17';
let clock = new Date(`${MONDAY}T06:00:00Z`);
let app: ReturnType<typeof createApp>;
let phone = 0;

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const readData = async (name: string) => JSON.parse(await readFile(new URL(`../../../data/${name}.json`, import.meta.url), 'utf-8')) as Json;

beforeAll(async () => {
  await startMongoMemory();
  await importSampleData(
    { foods: await readData('foods'), portionMeasures: await readData('portionMeasures'), groceryItems: await readData('groceryItems'), recipes: await readData('recipes') },
    { approveRecipes: true },
  );
  await Promise.all([MealPlanModel.init(), MealHistoryModel.init(), OwnDishModel.init()]);
}, 300_000);
afterAll(stopMongoMemory);
beforeEach(() => {
  clock = new Date(`${MONDAY}T06:00:00Z`);
  app = createApp({
    webOrigin: 'http://localhost:5173', logger: pino({ level: 'silent' }), isProduction: false, jwtSecret: JWT_SECRET,
    jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!', otpSecret: 'test-otp-secret-16c', smsProvider: new ConsoleSmsProvider(),
    goalParser: new MockGoalParser(), healthEncryptionKey: 'a'.repeat(64), now: () => clock,
  });
});
afterEach(async () => {
  await Promise.all([UserModel, ProfileModel, MealPlanModel, MealHistoryModel, OwnDishModel].map((m) => (m as typeof UserModel).deleteMany({})));
});

const TARGETS = { calcVersion: '1.0.0', calories: 1800, protein: 70, fat: 50, carbs: 268, bmr: 1300, tdee: 1800 };
const expectError = (response: { status: number; body: Json }, status: number, code: string) =>
  expect([response.status, response.body.error?.code], JSON.stringify(response.body)).toEqual([status, code]);

async function newUser(extra: Record<string, unknown> = {}) {
  const user = await UserModel.create({ phone: `+91980${String(++phone).padStart(7, '0')}`, role: 'user', tokenVersion: 0 });
  await ProfileModel.create({
    userId: user._id, mainGoal: 'eat_healthy', addOns: [], age: 30, sex: 'female', heightCm: 160, weightKg: 60,
    activityLevel: 'light', workoutDaysPerWeek: 2, dietType: 'veg', allergens: [], dislikes: [], foodStyle: 'home',
    region: 'pan_indian', weeklyBudgetInr: 3000, householdSize: 2, treatMealsPerWeek: 0, healthEligible: true,
    dataProcessingConsent: true, aboutYouComplete: true, targets: TARGETS, ...extra,
  });
  const id = user._id.toString();
  const token = signAccessToken(id, 'user', JWT_SECRET);
  const call = (method: 'get' | 'post' | 'put' | 'delete', path: string, body?: object) => {
    const r = request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`);
    return body ? r.send(body) : r;
  };
  const ok = async (method: 'get' | 'post' | 'put' | 'delete', path: string, body?: object): Promise<Json> => {
    const response = await call(method, path, body);
    expect(response.status, JSON.stringify(response.body)).toBeLessThan(300);
    return response.body;
  };
  return {
    id, call, ok,
    save: async (change: object = {}) => ownDishResponseSchema.parse(await ok('post', '/own-dishes', await dishBody(change))),
    current: async () => currentPlanResponseSchema.parse(await ok('get', '/plans/current')) as Json,
    approvedPlan: async () => {
      const plan = await ok('post', `/plans/${(await ok('post', '/plans')).id}/approve`);
      clock = new Date(`${TUESDAY}T06:00:00Z`);
      return plan;
    },
  };
}

const food = async (name: string) => (await FoodModel.findOne({ name }).lean())!;
const NO_MASALA: Masala = { hing: 'no', mustard_seeds: 'no', sesame_seeds: 'no', mixes: 'no' };
let keys = 0;
const newKey = () => `test-save-key-${String(++keys).padStart(6, '0')}`;
/** Rice with onion for two: 1 cup of rice and 2 medium onions. */
async function dishBody(change: object = {}) {
  const [rice, onion] = [await food('Rice'), await food('Onion')];
  return {
    saveKey: newKey(), name: 'Onion rice', mealTypes: ['lunch'], servings: 2, masala: NO_MASALA,
    items: [{ foodId: rice._id.toString(), amount: 1, unit: 'cup' }, { foodId: onion._id.toString(), amount: 2, unit: 'medium' }], ...change,
  };
}
const itemsOf = async (...list: [string, number][]) => Promise.all(list.map(async ([name, amount]) => ({ foodId: (await food(name))._id.toString(), amount, unit: 'g' })));
const LUNCH = { date: WEDNESDAY, slot: 'lunch' };
const mealsOf = (plan: Json, { date, slot }: { date: string; slot: string }): Json[] => plan.days.find((d: Json) => d.date === date).meals.filter((m: Json) => m.slot === slot);
const neededOf = (list: Json, foodId: unknown): number => list.items.find((i: Json) => i.foodId === String(foodId))?.neededGrams ?? 0;
const RICE_GRAMS = 92.5; // 1 cup is 185 g, for two

describe('home measures', () => {
  it('are the USDA weights from usdaWeights.json, without estimates and close matches', async () => {
    const names = new Set(((await readData('foods')) as Json[]).map((f) => f.name));
    const { weights } = await readData('usdaWeights');
    const sourced = (weights as Json[]).filter((w) => w.fdcId && !/close match/.test(w.note ?? '') && names.has(w.food) && Object.keys(w.grams).length > 0);
    expect(HOME_MEASURES).toEqual(Object.fromEntries(sourced.map((w) => [w.food, w.grams])));
  });
});

describe('the calculation', () => {
  it('works out one serving from the raw grams, and saves nothing', async () => {
    const user = await newUser();
    const [rice, onion] = [await food('Rice'), await food('Onion')];
    const { items, servings, masala } = await dishBody();
    const numbers = ownDishNumbersSchema.parse(await user.ok('post', '/own-dishes/preview', { items, servings, masala }));
    for (const key of ['kcal', 'protein', 'carbs', 'fat', 'fibre'] as const) {
      expect(numbers.nutrition[key], key).toBeCloseTo((rice.per100g[key] * RICE_GRAMS) / 100 + (onion.per100g[key] * 110) / 100, 0);
    }
    expect(numbers).toMatchObject({ dietType: 'vegan', jainSafe: false, allergens: [], mayContain: [], fit: { blocked: false } });
    expect(numbers.costPerServing).toBeGreaterThan(0);
    expect(await OwnDishModel.countDocuments()).toBe(0);
  });

  it('unanswered masala counts as not sure, and an empty form is fine', async () => {
    const user = await newUser();
    const numbers = ownDishNumbersSchema.parse(await user.ok('post', '/own-dishes/preview', { items: [], servings: 1, masala: {} }));
    expect(numbers).toMatchObject({ nutrition: { kcal: 0 }, allergens: [], mayContain: ['gluten', 'mustard', 'sesame'], jainSafe: false });
  });

  it('refuses a food we do not have, and a measure without a checked weight', async () => {
    const user = await newUser();
    const banana = (await food('Banana'))._id.toString();
    expectError(await user.call('post', '/own-dishes', await dishBody({ items: [{ foodId: 'a'.repeat(24), amount: 10, unit: 'g' }] })), 400, 'UNKNOWN_FOOD');
    expectError(await user.call('post', '/own-dishes', await dishBody({ items: [{ foodId: banana, amount: 1, unit: 'piece' }] })), 400, 'NO_WEIGHT');
    expect(await OwnDishModel.countDocuments()).toBe(0);
    const { foods } = await user.ok('get', '/own-dishes/foods?search=onion');
    expect(foods).toContainEqual({ foodId: (await food('Onion'))._id.toString(), name: expect.any(String), measures: expect.arrayContaining([{ unit: 'medium', grams: 110 }]) });
  });

  it('a new food value or price also counts for saved dishes', async () => {
    const user = await newUser();
    const dish = await user.save();
    const rice = await food('Rice');
    const item = (await GroceryItemModel.findOne({ foodIds: rice._id }).lean())!;
    try {
      await FoodModel.updateOne({ _id: rice._id }, { $set: { 'per100g.protein': rice.per100g.protein + 10 } });
      await recomputeRecipesUsingFood(rice._id);
      await GroceryItemModel.updateOne({ _id: item._id }, { $set: { pricePer100g: item.pricePer100g * 3 } });
      await recomputeRecipeCosts([rice._id]);
      const after = ownDishListSchema.parse(await user.ok('get', '/own-dishes')).dishes[0]!;
      expect(after.nutrition.protein).toBeCloseTo(dish.numbers.nutrition.protein + 9.25, 0);
      expect(after.costPerServing).toBeGreaterThan(dish.numbers.costPerServing);
    } finally {
      await FoodModel.updateOne({ _id: rice._id }, { $set: { per100g: rice.per100g } });
      await GroceryItemModel.updateOne({ _id: item._id }, { $set: { pricePer100g: item.pricePer100g } });
      await recomputeRecipesUsingFood(rice._id);
    }
  });
});

describe('my dishes', () => {
  it('saves, lists, opens, edits and deletes', async () => {
    const user = await newUser();
    const dish = await user.save();
    expect(dish).toMatchObject({ name: 'Onion rice', servings: 2, missing: [], masala: NO_MASALA, items: [{ amount: 1, unit: 'cup' }, { amount: 2, unit: 'medium' }] });
    expect(ownDishListSchema.parse(await user.ok('get', '/own-dishes'))).toMatchObject({ dishes: [{ id: dish.id, name: 'Onion rice', blocked: false }], max: MAX_OWN_DISHES });
    const edited = ownDishResponseSchema.parse(await user.ok('put', `/own-dishes/${dish.id}`, await dishBody({ name: 'Onion rice 2', servings: 1 })));
    expect(edited.numbers.nutrition.kcal).toBeCloseTo(dish.numbers.nutrition.kcal * 2, -1);
    expect((await user.ok('get', '/own-dishes')).dishes.map((d: Json) => d.name)).toEqual(['Onion rice 2']);
    expect(await OwnDishModel.countDocuments()).toBe(1); // no plan has the old one
    await user.ok('delete', `/own-dishes/${edited.id}`);
    expect((await user.ok('get', '/own-dishes')).dishes).toEqual([]);
    expect(await OwnDishModel.countDocuments()).toBe(0);
    expectError(await user.call('get', `/own-dishes/${edited.id}`), 404, 'NOT_FOUND');
  });

  it('"Try again" after a lost answer saves nothing twice', async () => {
    const user = await newUser();
    const body = await dishBody();
    const all = await Promise.all([1, 2, 3].map(() => user.call('post', '/own-dishes', body)));
    expect(all.map((r) => r.status)).toEqual([201, 201, 201]);
    expect(new Set(all.map((r) => r.body.id)).size).toBe(1);
    const edit = await dishBody({ name: 'Edited' });
    const first = await user.ok('put', `/own-dishes/${all[0]!.body.id}`, edit);
    expect((await user.ok('put', `/own-dishes/${all[0]!.body.id}`, edit)).id).toBe(first.id);
    expect(await OwnDishModel.countDocuments()).toBe(1);
  });

  it('has a limit for each user', async () => {
    const user = await newUser();
    const dish = await user.save();
    const { _id, ...row } = (await OwnDishModel.findById(dish.id).lean())! as Json;
    expect(_id).toBeDefined();
    await OwnDishModel.insertMany(Array.from({ length: MAX_OWN_DISHES - 1 }, () => ({ ...row, saveKey: newKey() })));
    expectError(await user.call('post', '/own-dishes', await dishBody()), 409, 'TOO_MANY_DISHES');
    await user.ok('put', `/own-dishes/${dish.id}`, await dishBody({ name: 'Still editable' }));
  });

  it('calculating has its own request limit, apart from the rest of the app', async () => {
    const user = await newUser();
    const body = { items: [], servings: 1, masala: {} };
    for (let i = 0; i < 300; i += 50) await Promise.all(Array.from({ length: 50 }, () => user.ok('post', '/own-dishes/preview', body)));
    const refused = await user.call('post', '/own-dishes/preview', body);
    expectError(refused, 429, 'RATE_LIMITED');
    expect(refused.body.error.details.retryAfterSeconds).toBeGreaterThan(0);
    await user.ok('get', '/own-dishes');
    await user.save();
    await (await newUser()).ok('post', '/own-dishes/preview', body);
  });

  it('someone who gets the doctor message sees no numbers here', async () => {
    const user = await newUser({ healthEligible: false, healthExclusionReasons: ['diabetes'] });
    expectError(await user.call('post', '/own-dishes/preview', { items: [], servings: 1, masala: {} }), 403, (await user.call('post', '/plans')).body.error.code);
  });
});

describe('another user', () => {
  it('cannot open, copy, edit, delete or plan the dish', async () => {
    const [asha, ravi] = [await newUser(), await newUser()];
    const { id } = await asha.save();
    expect((await ravi.ok('get', '/own-dishes')).dishes).toEqual([]);
    for (const response of [
      await ravi.call('get', `/own-dishes/${id}`), await ravi.call('get', `/own-dishes/copy/${id}`), await ravi.call('get', `/recipes/${id}`),
      await ravi.call('put', `/own-dishes/${id}`, await dishBody()), await ravi.call('delete', `/own-dishes/${id}`),
    ]) expectError(response, 404, 'NOT_FOUND');
    const plan = await ravi.approvedPlan();
    for (const path of ['swap', 'dishes']) expect((await ravi.call('post', `/plans/${plan.id}/${path}`, { ...LUNCH, recipeId: id })).status).toBeGreaterThanOrEqual(400);
    expect((await ravi.ok('get', `/plans/${plan.id}/dishes?change=add&date=${WEDNESDAY}&slot=lunch&recipeId=${id}`)).dishes).toEqual([]);
    expect((await asha.ok('get', `/own-dishes/${id}`)).id).toBe(id);
    expect((await request(app).get('/api/v1/own-dishes')).status).toBe(401);
  });
});

describe('"Change this dish"', () => {
  it('starts a private copy with the same numbers, and the recipe stays the same', async () => {
    const user = await newUser();
    const recipe = (await RecipeModel.findOne({ hidden: { $ne: true }, status: 'approved', 'seasonings.0': { $exists: true } }).lean())!;
    const copy = ownDishCopySchema.parse(await user.ok('get', `/own-dishes/copy/${recipe._id.toString()}`));
    expect(copy).toMatchObject({ name: recipe.name, servings: 1, missing: [], mealTypes: recipe.mealTypes });
    expect(await OwnDishModel.countDocuments()).toBe(0);
    const saved = await user.save({ name: copy.name, servings: 1, mealTypes: copy.mealTypes, masala: copy.masala, items: copy.items.map(({ foodId, amount, unit }) => ({ foodId, amount, unit })) });
    expect(saved.numbers.nutrition).toEqual(recipe.computed.nutrition);
    for (const allergen of recipe.computed.allergens) expect([...saved.numbers.allergens, ...saved.numbers.mayContain]).toContain(allergen);
    expect(await RecipeModel.findById(recipe._id).lean()).toEqual(recipe);
  });

  it('copies the sides of a meal too, and not a draft recipe', async () => {
    const user = await newUser();
    const recipe = (await RecipeModel.findOne({ hidden: { $ne: true } }).lean())!;
    const url = `/own-dishes/copy/${recipe._id.toString()}`;
    const [alone, meal] = [await user.ok('get', url), await user.ok('get', `${url}?sides=rice`)];
    const rice = (await food('Rice'))._id.toString();
    const riceOf = (body: Json) => body.items.find((i: Json) => i.foodId === rice)?.amount ?? 0;
    expect(riceOf(meal)).toBeGreaterThan(riceOf(alone));
    expect(meal.name).not.toBe(alone.name);
    await RecipeModel.updateOne({ _id: recipe._id }, { $set: { status: 'draft' } });
    try {
      expectError(await user.call('get', url), 404, 'NOT_FOUND');
    } finally {
      await RecipeModel.updateOne({ _id: recipe._id }, { $set: { status: 'approved' } });
    }
  });
});

describe('an own dish in the plan', () => {
  it('goes in with the chosen portion. Totals, the grocery list, the recipe page and Undo are right', async () => {
    const user = await newUser();
    const dish = await user.save();
    const plan = await user.approvedPlan();
    const url = `/plans/${plan.id}`;
    const rice = (await food('Rice'))._id;
    const before = neededOf(await user.ok('get', `${url}/grocery-list`), rice);
    const dayBefore = plan.days.find((d: Json) => d.date === WEDNESDAY);
    const added = await user.ok('post', `${url}/dishes`, { ...LUNCH, recipeId: dish.id, portion: 1.5 });
    const meal = mealsOf(added, LUNCH).find((m) => m.recipeId === dish.id);
    expect(meal).toMatchObject({ name: 'Onion rice', isOwn: true, isAdded: true, portion: 1.5, homeMeasure: '1½ servings', kcal: Math.round(dish.numbers.nutrition.kcal * 1.5) });
    expect(added.days.find((d: Json) => d.date === WEDNESDAY).totals.kcal).toBeCloseTo(dayBefore.totals.kcal + meal.kcal, 0);
    expect(neededOf(await user.ok('get', `${url}/grocery-list`), rice)).toBeCloseTo(before + RICE_GRAMS * 1.5 * 2, 0); // two people
    expect(recipeDetailResponseSchema.parse(await user.ok('get', `/recipes/${dish.id}`))).toMatchObject({ name: 'Onion rice', own: { canEdit: true }, steps: [] });
    const undone = await user.ok('post', `${url}/undo`, { undoId: added.undoId });
    expect(mealsOf(undone, LUNCH).some((m) => m.recipeId === dish.id)).toBe(false);
    expect(neededOf(await user.ok('get', `${url}/grocery-list`), rice)).toBe(before);
  });

  it('a dish that breaks the limits of the day is allowed, and the answer has the numbers for the red warning', async () => {
    const user = await newUser();
    const dish = await user.save({ name: 'Ghee rice', servings: 1, items: await itemsOf(['Rice', 300], ['Ghee', 100]) });
    const plan = await user.approvedPlan();
    const options = async (portion: number) =>
      planDishesResponseSchema.parse(await user.ok('get', `/plans/${plan.id}/dishes?change=swap&date=${WEDNESDAY}&slot=lunch&recipeId=${dish.id}&portion=${portion}`)) as Json;
    const [half, two] = [(await options(0.5)).dishes[0], (await options(2)).dishes[0]];
    expect(two).toMatchObject({ isOwn: true });
    expect(two.blocked).toBeUndefined();
    expect(JSON.stringify(two)).not.toBe(JSON.stringify(half));
    expect(two.kcal).toBeCloseTo(half.kcal * 4, -1);
    const changed = await user.ok('post', `/plans/${plan.id}/swap`, { ...LUNCH, recipeId: dish.id, portion: 2 });
    const day = changed.days.find((d: Json) => d.date === WEDNESDAY);
    expect(day.checkPassed).toBe(false);
    expect(day.totals.kcal).toBeGreaterThan(3000);
  });

  it.each([
    ['an allergy', { allergens: ['milk'] }, ['Paneer', 100], { allergies: [{ allergen: 'milk', foods: ['Paneer (Cottage Cheese)'], masala: [] }] }],
    ['the diet', { dietType: 'veg' }, ['Egg', 100], { diet: { dietType: 'veg', foods: ['Anda (Egg)'] } }],
  ] as const)('is blocked against %s, with the reason', async (what, profile, item, reason) => {
    const user = await newUser(profile);
    const dish = await user.save({ servings: 1, items: await itemsOf([...item] as [string, number]) });
    expect(dish.numbers.fit).toMatchObject({ blocked: true, ...reason });
    const plan = await user.approvedPlan();
    for (const path of ['swap', 'dishes']) expectError(await user.call('post', `/plans/${plan.id}/${path}`, { ...LUNCH, recipeId: dish.id }), 409, 'DISH_BLOCKED');
    const [shown] = (await user.ok('get', `/plans/${plan.id}/dishes?change=add&date=${WEDNESDAY}&slot=lunch&recipeId=${dish.id}`)).dishes;
    expect(shown.blocked.reason).toBe(what === 'the diet' ? 'diet' : 'allergen');
  });

  it('"Not sure" about a mix blocks a mustard allergy and names it. Answering "No" frees the dish', async () => {
    const user = await newUser({ allergens: ['mustard'] });
    const dish = await user.save({ masala: { ...NO_MASALA, mixes: 'unsure' } });
    expect(dish.numbers.fit).toMatchObject({ blocked: true, allergies: [{ allergen: 'mustard', foods: [], masala: [{ question: 'mixes', answer: 'unsure' }] }] });
    const fixed = await user.ok('put', `/own-dishes/${dish.id}`, await dishBody());
    expect(fixed.numbers.fit.blocked).toBe(false);
    const plan = await user.approvedPlan();
    await user.ok('post', `/plans/${plan.id}/dishes`, { ...LUNCH, recipeId: fixed.id });
  });

  it('editing and deleting change nothing in a saved plan: it opens, and its groceries stay', async () => {
    const user = await newUser();
    const dish = await user.save();
    const plan = await user.approvedPlan();
    const url = `/plans/${plan.id}`;
    await user.ok('post', `${url}/swap`, { ...LUNCH, recipeId: dish.id });
    const [planBefore, listBefore] = [await user.current(), await user.ok('get', `${url}/grocery-list`)];
    const edited = await user.ok('put', `/own-dishes/${dish.id}`, await dishBody({ name: 'Much more rice', servings: 1 }));
    await user.ok('delete', `/own-dishes/${edited.id}`);
    expect((await user.ok('get', '/own-dishes')).dishes).toEqual([]);
    expect((await user.current()).days).toEqual(planBefore.days);
    expect((await user.ok('get', `${url}/grocery-list`)).items).toEqual(listBefore.items);
    expect(await user.ok('get', `/recipes/${dish.id}`)).toMatchObject({ name: 'Onion rice', own: { canEdit: false } });
    // The old version can be copied, but not put in another meal.
    expect((await user.ok('get', `/own-dishes/copy/${dish.id}`)).name).toBe('Onion rice');
    expect((await user.call('post', `${url}/dishes`, { date: WEDNESDAY, slot: 'dinner', recipeId: dish.id })).status).toBeGreaterThanOrEqual(400);
    // Another change of that day still works with the old version in it.
    await user.ok('post', `${url}/swap`, { date: WEDNESDAY, slot: 'dinner' });
    expect(mealsOf(await user.current(), LUNCH).some((m) => m.recipeId === dish.id)).toBe(true);
  });

  it('Undo brings back an own dish that was edited after it was swapped away', async () => {
    const user = await newUser();
    const dish = await user.save();
    const plan = await user.approvedPlan();
    const url = `/plans/${plan.id}`;
    await user.ok('post', `${url}/swap`, { ...LUNCH, recipeId: dish.id });
    const swapped = await user.ok('post', `${url}/swap`, LUNCH);
    expect(mealsOf(swapped, LUNCH).some((m) => m.recipeId === dish.id)).toBe(false);
    await user.ok('put', `/own-dishes/${dish.id}`, await dishBody({ name: 'Edited since' }));
    const undone = await user.ok('post', `${url}/undo`, { undoId: swapped.undoId });
    expect(mealsOf(undone, LUNCH).find((m) => m.recipeId === dish.id)).toMatchObject({ name: 'Onion rice', isOwn: true });
    expect((await user.ok('get', `/recipes/${dish.id}`)).name).toBe('Onion rice');
  });

  it('an allergy or diet the user adds later gives the same warning as for our recipes', async () => {
    const user = await newUser();
    const dish = await user.save({ servings: 1, items: await itemsOf(['Rice', 60], ['Paneer', 50]), masala: { ...NO_MASALA, hing: 'yes' } });
    const plan = await user.approvedPlan();
    await user.ok('post', `/plans/${plan.id}/swap`, { ...LUNCH, recipeId: dish.id });
    const meal = async () => mealsOf(await user.current(), LUNCH).find((m) => m.recipeId === dish.id);
    expect((await meal()).allergyAlert).toBeUndefined();
    await updateProfile(user.id, (p) => void Object.assign(p, { allergens: ['milk'] }));
    expect((await meal()).allergyAlert).toEqual(['milk']);
    expect((await user.ok('get', `/recipes/${dish.id}`)).allergyAlert).toEqual(['milk']);
    await updateProfile(user.id, (p) => void Object.assign(p, { allergens: ['gluten'] }));
    expect(await meal()).toMatchObject({ leaveOut: ['hing'] });
    await updateProfile(user.id, (p) => void Object.assign(p, { allergens: [], dietType: 'vegan' }));
    expect((await meal()).dietAlert).toBe('vegan');
  });

  it('a new plan never has own dishes, and says which ones are left out', async () => {
    const user = await newUser();
    const dish = await user.save();
    const plan = await user.approvedPlan();
    await user.ok('post', `/plans/${plan.id}/swap`, { ...LUNCH, recipeId: dish.id });
    const draft = await user.ok('post', '/plans', { replaceApproved: true });
    expect(draft.ownDishesLeftOut).toEqual(['Onion rice']);
    expect(draft.days.flatMap((d: Json) => d.meals).some((m: Json) => m.isOwn)).toBe(false);
    const approved = await user.ok('post', `/plans/${draft.id}/approve`);
    expect(approved.ownDishesLeftOut).toBeUndefined();
  });

  it('the note stays when the draft is made again, and goes when the dish is added back', async () => {
    const user = await newUser();
    const dish = await user.save();
    const first = await user.ok('post', '/plans');
    await user.ok('post', `/plans/${first.id}/swap`, { ...LUNCH, recipeId: dish.id });
    expect((await user.ok('post', '/plans')).ownDishesLeftOut).toEqual(['Onion rice']);
    const again = await user.ok('post', '/plans');
    expect(again.ownDishesLeftOut).toEqual(['Onion rice']);
    const added = await user.ok('post', `/plans/${again.id}/dishes`, { ...LUNCH, recipeId: dish.id });
    expect(added.ownDishesLeftOut).toBeUndefined();
    expect((await user.current()).ownDishesLeftOut).toBeUndefined();
  });

  it('also names an own dish from a day that is over', async () => {
    const user = await newUser();
    const dish = await user.save();
    const plan = await user.approvedPlan();
    await user.ok('post', `/plans/${plan.id}/swap`, { ...LUNCH, recipeId: dish.id });
    clock = new Date('2026-06-19T06:00:00Z'); // Friday
    expect((await user.ok('post', '/plans', { replaceApproved: true })).ownDishesLeftOut).toEqual(['Onion rice']);
  });
});
