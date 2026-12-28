import { readFile } from 'node:fs/promises';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { changedPlanResponseSchema, currentPlanResponseSchema } from '@eat2goal/shared';
import { createApp } from '../../app.js';
import { FoodModel } from '../../models/Food.js';
import { InstamartConnectionModel, InstamartOrderModel, InstamartPreviewModel } from '../../models/Instamart.js';
import { MealHistoryModel } from '../../models/MealHistory.js';
import { MealPlanModel } from '../../models/MealPlan.js';
import { PantryModel } from '../../models/Pantry.js';
import { ProfileModel } from '../../models/Profile.js';
import { RecipeModel } from '../../models/Recipe.js';
import { UserModel } from '../../models/User.js';
import { importSampleData } from '../../seed.js';
import { MockGoalParser } from '../../services/goal/GoalParser.js';
import { MockGoogleVerifier } from '../../services/google/GoogleVerifier.js';
import { MockInstamartClient } from '../../services/instamart/mockClient.js';
import { loadEligibleProfile, loadPlannerContext } from '../../services/planner/plannerContext.js';
import { ConsoleSmsProvider } from '../../services/sms/SmsProvider.js';
import { startMongoMemory, stopMongoMemory } from '../../test/mongoMemory.js';
import { signAccessToken } from '../auth/jwtUtils.js';

// Changing one dish of an APPROVED plan. Made-up users, sample recipes and the mock Swiggy only.

const JWT_SECRET = 'test-jwt-secret-32-characters-long!!';
const MONDAY = '2026-06-15';
const TUESDAY = '2026-06-16';
const WEDNESDAY = '2026-06-17';
let clock = new Date(`${MONDAY}T06:00:00Z`);
let app: ReturnType<typeof createApp>;
let mock: MockInstamartClient;
let phone = 0;

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

beforeAll(async () => {
  await startMongoMemory();
  const read = async (name: string) => JSON.parse(await readFile(new URL(`../../../data/${name}.json`, import.meta.url), 'utf-8')) as unknown[];
  await importSampleData(
    { foods: await read('foods'), portionMeasures: await read('portionMeasures'), groceryItems: await read('groceryItems'), recipes: await read('recipes') },
    { approveRecipes: true },
  );
  await Promise.all([MealPlanModel.init(), MealHistoryModel.init()]);
}, 300_000);
afterAll(stopMongoMemory);
beforeEach(() => {
  clock = new Date(`${MONDAY}T06:00:00Z`); // 11:30 in India: breakfast is over
  mock = new MockInstamartClient();
  mock.searchFallback = (query) => [
    {
      productId: 'p', displayName: query, inStock: true, isAvail: true,
      variations: [{ spinId: `spin-${query}`, skuId: `sku-${query}`, quantityDescription: '1 kg', displayName: query, mrp: 120, offerPrice: 100, isInStockAndAvailable: true, vegClassifier: 'VEG' }],
    },
  ];
  app = createApp({
    webOrigin: 'http://localhost:5173', logger: pino({ level: 'silent' }), isProduction: false, jwtSecret: JWT_SECRET,
    jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!', otpSecret: 'test-otp-secret-16c', smsProvider: new ConsoleSmsProvider(),
    goalParser: new MockGoalParser(), googleVerifier: new MockGoogleVerifier(), healthEncryptionKey: 'a'.repeat(64), now: () => clock,
    instamart: { client: mock, tokenKey: 'b'.repeat(64), redirectUri: 'http://localhost:4000/api/v1/instamart/callback', now: () => clock, checkoutEnabled: true },
  });
});
afterEach(async () => {
  await Promise.all([UserModel, ProfileModel, PantryModel, MealPlanModel, MealHistoryModel, InstamartConnectionModel, InstamartPreviewModel, InstamartOrderModel].map((m) => (m as typeof UserModel).deleteMany({})));
});

const TARGETS = { calcVersion: '1.0.0', calories: 1800, protein: 70, fat: 50, carbs: 268, bmr: 1300, tdee: 1800 };
const goTo = (date: string, time = '06:00') => (clock = new Date(`${date}T${time}:00Z`));
const expectError = (response: { status: number; body: Json }, status: number, code: string) =>
  expect([response.status, response.body.error?.code], JSON.stringify(response.body)).toEqual([status, code]);

async function newUser(extra: Record<string, unknown> = {}) {
  const user = await UserModel.create({ phone: `+91990${String(++phone).padStart(7, '0')}`, role: 'user', tokenVersion: 0 });
  await ProfileModel.create({
    userId: user._id, mainGoal: 'eat_healthy', addOns: [], age: 30, sex: 'female', heightCm: 160, weightKg: 60,
    activityLevel: 'light', workoutDaysPerWeek: 2, dietType: 'veg', allergens: [], dislikes: [], foodStyle: 'home',
    region: 'pan_indian', weeklyBudgetInr: 3000, householdSize: 1, treatMealsPerWeek: 0, healthEligible: true,
    dataProcessingConsent: true, aboutYouComplete: true, targets: TARGETS, ...extra,
  });
  const id = user._id.toString();
  const token = signAccessToken(id, 'user', JWT_SECRET);
  const call = (method: 'get' | 'post' | 'put', path: string, body?: object) => {
    const r = request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`);
    return body ? r.send(body) : r;
  };
  const ok = async (method: 'get' | 'post' | 'put', path: string, body?: object): Promise<Json> => {
    const response = await call(method, path, body);
    expect(response.status, JSON.stringify(response.body)).toBeLessThan(300);
    return response.body;
  };
  return {
    id, call, ok,
    current: () => ok('get', '/plans/current'),
    approve: (planId: string) => ok('post', `/plans/${planId}/approve`),
    dishes: (planId: string, change: string, date: string, slot: string, q = '') =>
      ok('get', `/plans/${planId}/dishes?change=${change}&date=${date}&slot=${slot}${q ? `&q=${encodeURIComponent(q)}` : ''}`),
  };
}
const slotOf = (plan: Json, date: string, slot: string): Json[] => plan.days.find((d: Json) => d.date === date).meals.filter((m: Json) => m.slot === slot);
const mainOf = (plan: Json, date: string, slot: string): Json => slotOf(plan, date, slot).find((m) => m.kind === 'recipe' && !m.isAdded);
/** Raw grams of each food in the recipes of these meals, for one person. */
const gramsFor = async (meals: Json[]) => {
  const recipes = new Map((await RecipeModel.find().lean()).map((r) => [r._id.toString(), r]));
  const grams = new Map<string, number>();
  for (const m of meals.filter((x) => x.kind === 'recipe')) {
    for (const i of recipes.get(m.recipeId)!.ingredients) grams.set(i.foodId.toString(), (grams.get(i.foodId.toString()) ?? 0) + i.rawGrams * m.portion);
  }
  return grams;
};
const LUNCH = { date: WEDNESDAY, slot: 'lunch' };
const grams = (list: Json): Map<string, number> => new Map(list.items.map((i: Json) => [i.foodId, i.neededGrams]));
const historyOf = async (userId: string, date: string) =>
  (await MealHistoryModel.find({ userId, date: new Date(date) }).lean()).map((r) => `${r.slot}:${r.recipeId.toString()}`).sort();
const recipeRows = (day: Json) => day.meals.filter((m: Json) => m.kind === 'recipe').map((m: Json) => `${m.slot}:${m.recipeId}`).sort();
const dayOf = (plan: Json, date: string): Json => plan.days.find((d: Json) => d.date === date);

/** Approved on Monday, and today is Tuesday. */
async function approvedUser(extra: Record<string, unknown> = {}) {
  const user = await newUser(extra);
  const plan = await user.approve((await user.ok('post', '/plans')).id);
  goTo(TUESDAY);
  const url = `/plans/${plan.id}`;
  return { ...user, plan, url, list: () => user.ok('get', `${url}/grocery-list`) };
}
/** Puts a dish with milk in this meal of a draft, so a later milk allergy hits it. */
async function withMilk(user: Awaited<ReturnType<typeof newUser>>, plan: Json, date: string, slot: string): Promise<string> {
  const has = (await RecipeModel.find({ 'computed.allergens': 'milk', 'computed.dietType': 'veg', hidden: { $ne: true } })).filter((r) => (r.mealTypes as string[]).includes(slot)).map((r) => r.id as string);
  const now = mainOf(plan, date, slot).recipeId;
  if (has.includes(now)) return now;
  await user.ok('post', `/plans/${plan.id}/swap`, { date, slot, recipeId: has[0] });
  return has[0]!;
}
/** Connects the mock Swiggy and makes a cart preview. */
async function cart(user: Awaited<ReturnType<typeof approvedUser>>) {
  const { authorizeUrl } = await user.ok('post', '/instamart/connect');
  const back = await request(app).get('/api/v1/instamart/callback').query(mock.approve(authorizeUrl, user.id));
  await user.ok('post', '/instamart/connect/complete', { code: new URL(back.headers.location!).searchParams.get('code')! });
  const preview = async () => `/instamart/cart-previews/${(await user.ok('post', `/instamart${user.url}/cart-preview`, { addressId: 'addr-home' })).id}`;
  const fill = (url: string) => user.call('post', `${url}/fill`, { confirm: true, replaceCart: true });
  return { preview, fill };
}

describe('from tomorrow on', () => {
  it('a swap changes the meal, the numbers, the list and the history together, and only for that day', async () => {
    const user = await approvedUser();
    const before = await user.list();
    const answer = changedPlanResponseSchema.parse(await user.ok('post', `${user.url}/swap`, LUNCH)) as Json;
    expect(answer).toMatchObject({ status: 'approved', canChange: true });
    expect(mainOf(answer, WEDNESDAY, 'lunch').recipeId).not.toBe(mainOf(user.plan, WEDNESDAY, 'lunch').recipeId);
    for (const day of user.plan.days) if (day.date !== WEDNESDAY) expect(dayOf(answer, day.date)).toEqual(day);

    // The list in the answer is the list on the Grocery tab, with the total of the answer.
    const after = await user.list();
    expect(answer.groceryList).toEqual(after);
    expect(answer.groceryPreview.totalCostInr).toBe(after.totalCostInr);
    // The needs moved by exactly the difference between the two days.
    const [old, now, was, is] = [await gramsFor(dayOf(user.plan, WEDNESDAY).meals), await gramsFor(dayOf(answer, WEDNESDAY).meals), grams(before), grams(after)];
    const sides = new Set([...dayOf(user.plan, WEDNESDAY).meals, ...dayOf(answer, WEDNESDAY).meals].filter((m: Json) => m.kind === 'side').map((m: Json) => m.foodId));
    for (const id of new Set([...was.keys(), ...is.keys()])) {
      if (sides.has(id)) continue;
      expect(Math.abs((is.get(id) ?? 0) - (was.get(id) ?? 0) - ((now.get(id) ?? 0) - (old.get(id) ?? 0))), id).toBeLessThanOrEqual(0.21);
    }
    expect(await historyOf(user.id, WEDNESDAY)).toEqual(recipeRows(dayOf(answer, WEDNESDAY)));
    expect(await historyOf(user.id, TUESDAY)).toEqual(recipeRows(dayOf(user.plan, TUESDAY)));
    expect(currentPlanResponseSchema.parse(await user.current()).days).toEqual(answer.days);
  });

  it('Undo puts the meals, the list and the history back exactly', async () => {
    const user = await approvedUser();
    const [before, history] = [await user.list(), await historyOf(user.id, WEDNESDAY)];
    const changed = await user.ok('post', `${user.url}/swap`, LUNCH);
    const undone = await user.ok('post', `${user.url}/undo`, { undoId: changed.undoId });
    expect(undone.days).toEqual(user.plan.days);
    expect(undone.summary).toEqual(user.plan.summary);
    expect(undone.alsoBuy).toBeUndefined();
    expect(await user.list()).toEqual(before);
    expect(await historyOf(user.id, WEDNESDAY)).toEqual(history);
  });

  it('adds and removes a dish, with "at home" kept and the approved household', async () => {
    const user = await approvedUser({ householdSize: 2 });
    const before = await user.list();
    const items = [{ foodId: before.items[0].foodId, grams: 123 }];
    await user.ok('put', '/pantry', { items });
    await ProfileModel.updateOne({ userId: user.id }, { householdSize: 4 });
    const { dishes } = await user.dishes(user.plan.id, 'add', WEDNESDAY, 'lunch');
    const dish = dishes[0];
    const added = await user.ok('post', `${user.url}/dishes`, { ...LUNCH, recipeId: dish.recipeId });
    const [was, is] = [grams(before), grams(added.groceryList)];
    for (const i of (await RecipeModel.findById(dish.recipeId))!.ingredients) {
      const id = i.foodId.toString();
      expect(is.get(id)! - (was.get(id) ?? 0)).toBeGreaterThanOrEqual(i.rawGrams * 2 - 0.2);
    }
    expect(added.groceryList.householdSize).toBe(2);
    expect(added.groceryList.items.find((i: Json) => i.foodId === items[0]!.foodId).pantryGrams).toBe(123);
    expect((await user.ok('get', '/pantry')).items).toMatchObject(items);

    const removed = await user.ok('post', `${user.url}/dishes/remove`, { ...LUNCH, recipeId: dish.recipeId });
    // The budget is shared by 4 people now, so a day may get a budget note. The meals and numbers are the old ones.
    const numbers = (p: Json) => p.days.map((d: Json) => [d.date, d.meals, d.totals]);
    expect(numbers(removed)).toEqual(numbers(user.plan));
    expect(grams(removed.groceryList)).toEqual(was);
    expect(removed.alsoBuy).toEqual([]);
    expect(removed.groceryList.items.find((i: Json) => i.foodId === items[0]!.foodId).pantryGrams).toBe(123);
  });

  it('"Also buy" is what the list from before does not cover, and nothing that is at home', async () => {
    const user = await approvedUser();
    const before = new Map<string, Json>((await user.list()).items.map((i: Json) => [i.foodId, i]));
    const isNew = (i: { foodId: { toString(): string } }) => !before.has(i.foodId.toString());
    // Plans are random: look for a meal whose dish list has a dish with a food that is not on the list yet.
    const found = [];
    for (const day of user.plan.days.slice(2)) {
      for (const slot of ['lunch', 'dinner', 'breakfast', 'snack']) {
        if (found.length > 0) break;
        const { dishes } = await user.dishes(user.plan.id, 'swap', day.date, slot);
        const recipes = await RecipeModel.find({ _id: { $in: dishes.filter((d: Json) => !d.blocked).map((d: Json) => d.recipeId) } });
        const recipe = recipes.find((r) => r.ingredients.some(isNew));
        if (recipe) found.push({ ref: { date: day.date, slot }, recipe });
      }
    }
    const { ref, recipe } = found[0]!;
    const changed = await user.ok('post', `${user.url}/swap`, { ...ref, recipeId: recipe.id });
    expect(changed.alsoBuy.length).toBeGreaterThan(0);
    for (const i of recipe.ingredients.filter(isNew)) {
      expect(changed.alsoBuy.find((x: Json) => x.foodId === i.foodId.toString()).grams).toBeCloseTo(i.rawGrams * mainOf(changed, ref.date, ref.slot).portion, 0);
    }
    for (const { foodId, grams: extra } of changed.alsoBuy) {
      const line = changed.groceryList.items.find((i: Json) => i.foodId === foodId);
      expect(extra).toBeCloseTo(line.toBuyGrams - (before.get(foodId)?.packGrams ?? 0), 1);
    }
    // The dish from the approval comes back: its food was on the first list, so there is nothing to buy.
    const back = await user.ok('post', `${user.url}/swap`, { ...ref, recipeId: mainOf(user.plan, ref.date, ref.slot).recipeId });
    const missing = back.alsoBuy.filter((x: Json) => before.has(x.foodId) && x.grams > 1 && back.groceryList.items.find((i: Json) => i.foodId === x.foodId).toBuyGrams <= before.get(x.foodId).packGrams);
    expect(missing).toEqual([]);

    // Everything is at home already: nothing to buy after a change.
    const home = await approvedUser();
    await home.ok('put', '/pantry', { items: (await FoodModel.find()).map((f) => ({ foodId: f.id, grams: 50_000 })) });
    expect((await home.ok('post', `${home.url}/swap`, LUNCH)).alsoBuy).toEqual([]);
  });

  it('an allergy or diet conflict stays blocked', async () => {
    const user = await approvedUser();
    const meat = (await RecipeModel.findOne({ 'computed.dietType': 'nonveg', mealTypes: 'lunch' }))!;
    expectError(await user.call('post', `${user.url}/swap`, { ...LUNCH, recipeId: meat.id }), 409, 'DISH_BLOCKED');
    expectError(await user.call('post', `${user.url}/dishes`, { ...LUNCH, recipeId: meat.id }), 409, 'DISH_BLOCKED');
  });

  it('is only for the owner, and not on a plan that was replaced', async () => {
    const user = await approvedUser();
    const other = await newUser();
    expectError(await other.call('post', `${user.url}/swap`, LUNCH), 404, 'NOT_FOUND');
    await user.approve((await user.ok('post', '/plans', { replaceApproved: true })).id);
    expectError(await user.call('post', `${user.url}/swap`, LUNCH), 409, 'PLAN_REPLACED');
  });
});

describe('today and the days before', () => {
  it.each([[TUESDAY, 'today'], [MONDAY, 'a past day']])('%s, %s: nothing can change', async (date) => {
    const user = await approvedUser();
    const list = await user.list();
    const ref = { date, slot: 'dinner' };
    const recipeId = mainOf(user.plan, WEDNESDAY, 'lunch').recipeId;
    expectError(await user.call('post', `${user.url}/swap`, ref), 409, 'DAY_LOCKED');
    expectError(await user.call('post', `${user.url}/swap`, { ...ref, recipeId }), 409, 'DAY_LOCKED');
    expectError(await user.call('post', `${user.url}/dishes`, { ...ref, recipeId }), 409, 'DAY_LOCKED');
    expectError(await user.call('post', `${user.url}/dishes/remove`, { ...ref, recipeId }), 409, 'DAY_LOCKED');
    expectError(await user.call('get', `${user.url}/dishes?change=swap&date=${date}&slot=dinner`), 409, 'DAY_LOCKED');
    expect((await user.current()).days).toEqual(user.plan.days);
    expect(await user.list()).toEqual(list);
  });

  it('Undo is refused once its day has started', async () => {
    const user = await approvedUser();
    const { undoId } = await user.ok('post', `${user.url}/swap`, LUNCH);
    goTo(WEDNESDAY);
    expectError(await user.call('post', `${user.url}/undo`, { undoId }), 409, 'DAY_LOCKED');
  });

  it('only a dish that is not safe any more can be swapped today, for a safe one, and the rest of the day stays', async () => {
    const user = await newUser();
    const draft = await user.ok('post', '/plans');
    const milky = await withMilk(user, draft, TUESDAY, 'dinner');
    const plan = await user.approve(draft.id);
    goTo(TUESDAY);
    const url = `/plans/${plan.id}`;
    const dinner = { date: TUESDAY, slot: 'dinner' };
    expectError(await user.call('post', `${url}/swap`, dinner), 409, 'DAY_LOCKED');

    // The new allergy also hits other days: that does not stop today's swap.
    await ProfileModel.updateOne({ userId: user.id }, { allergens: ['milk'] });
    const alerts = (await user.current()).days.find((d: Json) => d.date === TUESDAY).meals;
    expect(alerts.find((m: Json) => m.recipeId === milky).allergyAlert).toEqual(['milk']);
    expectError(await user.call('post', `${url}/swap`, { ...dinner, recipeId: milky }), 409, 'DISH_BLOCKED');
    expectError(await user.call('post', `${url}/dishes`, { ...dinner, recipeId: milky }), 409, 'DAY_LOCKED');
    const { dishes } = await user.dishes(plan.id, 'swap', TUESDAY, 'dinner');
    expect(dishes.every((d: Json) => !d.blocked)).toBe(true);
    const changed = await user.ok('post', `${url}/swap`, { ...dinner, recipeId: dishes[0].recipeId });
    const now = mainOf(changed, TUESDAY, 'dinner');
    expect((await RecipeModel.findById(now.recipeId))!.computed.allergens).not.toContain('milk');
    expect(now.allergyAlert).toBeUndefined();
    const others = (p: Json) => dayOf(p, TUESDAY).meals.filter((m: Json) => m.slot !== 'dinner').map((m: Json) => [m.slot, m.recipeId, m.portion]);
    expect(others(changed)).toEqual(others(plan));
    // The unsafe dish cannot come back, and the safe one is locked like the rest of today.
    expect(changed.undoId).toBeUndefined();
    expectError(await user.call('post', `${url}/swap`, dinner), 409, 'DAY_LOCKED');
    expect(await historyOf(user.id, TUESDAY)).toEqual(recipeRows(dayOf(changed, TUESDAY)));
  });

  it('a diet change counts too, with one tap', async () => {
    const user = await newUser();
    const draft = await user.ok('post', '/plans');
    await withMilk(user, draft, TUESDAY, 'dinner');
    const plan = await user.approve(draft.id);
    goTo(TUESDAY);
    await ProfileModel.updateOne({ userId: user.id }, { dietType: 'vegan' });
    const response = await user.call('post', `/plans/${plan.id}/swap`, { date: TUESDAY, slot: 'dinner' });
    // A one-tap swap never goes below the calorie floor, so it may also find nothing. It never gives an unsafe dish.
    if (response.status === 409) expectError(response, 409, 'NO_ALTERNATIVE');
    else expect(mainOf(response.body, TUESDAY, 'dinner').dietAlert).toBeUndefined();
  });

  it('works when today is from the plan before: today, its food and the history change, the new week does not', async () => {
    const user = await newUser();
    const draft = await user.ok('post', '/plans');
    const milky = await withMilk(user, draft, TUESDAY, 'dinner');
    await user.approve(draft.id);
    goTo(TUESDAY);
    const next = await user.approve((await user.ok('post', '/plans', { replaceApproved: true })).id);
    expect(next.weekStart).toBe(WEDNESDAY);
    await ProfileModel.updateOne({ userId: user.id }, { allergens: ['milk'] });
    const url = `/plans/${next.id}`;
    const { dishes } = await user.dishes(next.id, 'swap', TUESDAY, 'dinner');
    const changed = await user.ok('post', `${url}/swap`, { date: TUESDAY, slot: 'dinner', recipeId: dishes[0].recipeId });
    expect(changed.today.meals.find((m: Json) => m.slot === 'dinner').recipeId).toBe(dishes[0].recipeId);
    expect(changed.days.map(recipeRows)).toEqual(next.days.map(recipeRows));

    const current = await user.current();
    expect(current.today).toEqual(changed.today);
    // Only dinner was swapped: the same dish may be planned in another meal of that day.
    expect(current.today.meals.some((m: Json) => m.slot === 'dinner' && m.recipeId === milky)).toBe(false);
    expect(await historyOf(user.id, TUESDAY)).toEqual(recipeRows(changed.today));
    expect(changed.groceryList.restOfDay).toBe(TUESDAY);
    const list = grams(await user.ok('get', `${url}/grocery-list`));
    for (const [id, need] of await gramsFor(changed.today.meals.filter((m: Json) => m.slot === 'dinner'))) expect(list.get(id) ?? 0, id).toBeGreaterThanOrEqual(need - 0.2);

    // A third plan keeps the safe dish of today.
    await user.ok('post', '/plans', { replaceApproved: true }).then((d: Json) => user.approve(d.id));
    expect((await user.current()).today.meals).toEqual(changed.today.meals);
  });

  it('a meal of today that is over can be swapped, but its food stays on the list and there is nothing to buy', async () => {
    const user = await newUser();
    const draft = await user.ok('post', '/plans');
    await withMilk(user, draft, TUESDAY, 'lunch');
    const plan = await user.approve(draft.id);
    goTo(TUESDAY, '12:00'); // 17:30 in India
    const before = await user.ok('get', `/plans/${plan.id}/grocery-list`);
    await ProfileModel.updateOne({ userId: user.id }, { allergens: ['milk'] });
    const { dishes } = await user.dishes(plan.id, 'swap', TUESDAY, 'lunch');
    const changed = await user.ok('post', `/plans/${plan.id}/swap`, { date: TUESDAY, slot: 'lunch', recipeId: dishes[0].recipeId });
    expect(changed.alsoBuy).toEqual([]);
    expect(changed.groceryList).toEqual(before);
  });
});

describe('a side that is not safe any more', () => {
  const HUNGRY = { mainGoal: 'build_muscle', householdSize: 2, targets: { ...TARGETS, protein: 125 } };
  const sideOf = (day: Json): Json => day.meals.find((m: Json) => m.kind === 'side');
  /** A draft with a milk side on Tuesday and Wednesday. Plans are random, so a few are tried. */
  async function withSides() {
    const user = await newUser(HUNGRY);
    for (let i = 0; i < 20; i++) {
      const plan = await user.ok('post', '/plans');
      if (sideOf(dayOf(plan, TUESDAY)) && sideOf(dayOf(plan, WEDNESDAY))) return { user, plan };
    }
    throw new Error('No plan with sides');
  }
  const milkAllergy = (userId: string) => ProfileModel.updateOne({ userId }, { allergens: ['milk'] });
  const wantFor = (day: Json) => ({ date: day.date, slot: sideOf(day).slot, foodId: sideOf(day).foodId });
  const without = (day: Json) => day.meals.filter((m: Json) => m !== sideOf(day)).map((m: Json) => [m.slot, m.recipeId, m.foodId, m.portion]);
  const mealsIn = (day: Json) => day.meals.map((m: Json) => [m.slot, m.recipeId, m.foodId, m.portion]);
  /** Removes the side, and checks that the day, the week and the list moved together by exactly this side. */
  async function removeAndCheck(user: Json, plan: Json, before: Json, date: string) {
    const old = dayOf(plan, date);
    const side = sideOf(old);
    const changed = changedPlanResponseSchema.parse(await user.ok('post', `/plans/${plan.id}/dishes/remove`, wantFor(old))) as Json;
    const day = dayOf(changed, date);
    expect(mealsIn(day)).toEqual(without(old));
    for (const key of ['kcal', 'protein', 'costInr']) expect(day.totals[key], key).toBeCloseTo(old.totals[key] - side[key], 0);
    expect(changed.summary.averages.protein).toBeLessThan(plan.summary.averages.protein);
    expect(changed.summary.estimatedGroceryCostInr).toBeLessThan(plan.summary.estimatedGroceryCostInr);
    expect(changed.undoId).toBeUndefined();
    if (before) {
      const context = await loadPlannerContext(await loadEligibleProfile(user.id), clock, new Date(`${MONDAY}T00:00:00Z`));
      const { rawGrams } = context.sides!.find((s) => s.id === side.foodId)!;
      const [was, is] = [grams(before), grams(changed.groceryList)];
      expect(was.get(side.foodId)! - (is.get(side.foodId) ?? 0)).toBeCloseTo(rawGrams * side.portion * 2, 0);
      for (const [id, need] of was) if (id !== side.foodId) expect(is.get(id), id).toBe(need);
      expect(changed.alsoBuy).toEqual([]);
      expect(changed.groceryPreview.totalCostInr).toBeLessThanOrEqual(before.totalCostInr);
      expect(await user.ok('get', `/plans/${plan.id}/grocery-list`)).toEqual(changed.groceryList);
    }
    return changed;
  }

  it('can be removed today and tomorrow, also when other dishes are not safe either. There is no Undo', async () => {
    const { user, plan: draft } = await withSides();
    const plan = await user.approve(draft.id);
    goTo(TUESDAY, '00:30'); // 06:00 in India: every meal is still ahead
    await milkAllergy(user.id);
    const list = await user.ok('get', `/plans/${plan.id}/grocery-list`);
    const first = await removeAndCheck(user, plan, list, TUESDAY);
    await removeAndCheck(user, first, first.groceryList, WEDNESDAY);
    expect((await MealPlanModel.findById(plan.id))!.lastChange?._id).toBeUndefined();
  });

  it('an earlier Undo is gone, so the side cannot come back that way', async () => {
    const { user, plan: draft } = await withSides();
    const plan = await user.approve(draft.id);
    goTo(TUESDAY);
    const { undoId } = await user.ok('post', `/plans/${plan.id}/swap`, { date: '2026-06-19', slot: 'lunch' });
    await milkAllergy(user.id);
    await user.ok('post', `/plans/${plan.id}/dishes/remove`, wantFor(dayOf(plan, WEDNESDAY)));
    expectError(await user.call('post', `/plans/${plan.id}/undo`, { undoId }), 409, 'UNDO_GONE');
  });

  it('a diet change counts too, on a draft, and says when the day is short on protein', async () => {
    const { user, plan } = await withSides();
    const before = await user.ok('get', `/plans/${plan.id}/grocery-preview`);
    await ProfileModel.updateOne({ userId: user.id }, { dietType: 'vegan' });
    const changed = await removeAndCheck(user, plan, null, TUESDAY);
    expect(changed.groceryPreview.totalCostInr).toBeLessThanOrEqual(before.totalCostInr);
    const day = dayOf(changed, TUESDAY);
    // The gap is the real one: the target minus the new total.
    const low = day.misses.find((m: Json) => m.rule === 'protein');
    expect(low !== undefined || day.totals.protein >= 100).toBe(true);
    if (low) expect(low).toMatchObject({ direction: 'low', amount: Math.max(1, Math.round(125 - day.totals.protein)) });
  });

  it('a safe side stays: not today, not on a past day, not tomorrow', async () => {
    const { user, plan: draft } = await withSides();
    const plan = await user.approve(draft.id);
    goTo(TUESDAY);
    const remove = (body: object) => user.call('post', `/plans/${plan.id}/dishes/remove`, body);
    expectError(await remove(wantFor(dayOf(plan, TUESDAY))), 409, 'DAY_LOCKED');
    expectError(await remove(wantFor(dayOf(plan, WEDNESDAY))), 409, 'SIDE_FITS');
    // An allergy to something else does not make it unsafe.
    await ProfileModel.updateOne({ userId: user.id }, { allergens: ['fish'] });
    expectError(await remove(wantFor(dayOf(plan, TUESDAY))), 409, 'DAY_LOCKED');
    await milkAllergy(user.id);
    goTo(WEDNESDAY);
    expectError(await remove(wantFor(dayOf(plan, TUESDAY))), 409, 'DAY_LOCKED');
    expectError(await remove({ ...wantFor(dayOf(plan, '2026-06-17')), foodId: plan.id }), 409, 'DAY_LOCKED');
    expect((await user.current()).days.map(mealsIn)).toEqual(plan.days.map(mealsIn));
  });

  it('works when today is from the plan before', async () => {
    const { user, plan: draft } = await withSides();
    await user.approve(draft.id);
    goTo(TUESDAY, '00:30');
    const next = await user.approve((await user.ok('post', '/plans', { replaceApproved: true })).id);
    await milkAllergy(user.id);
    const old = (await user.current()).today;
    const changed = await user.ok('post', `/plans/${next.id}/dishes/remove`, wantFor(old));
    expect(mealsIn(changed.today)).toEqual(without(old));
    expect((await user.current()).today).toEqual(changed.today);
    expect(changed.days.map(mealsIn)).toEqual(next.days.map(mealsIn));
  });

  it('works when the dish next to it was taken out of the recipe list', async () => {
    const { user, plan: draft } = await withSides();
    const { slot } = sideOf(dayOf(draft, WEDNESDAY));
    const { recipeId } = mainOf(draft, WEDNESDAY, slot);
    await RecipeModel.updateOne({ _id: recipeId }, { status: 'retired' });
    try {
      await milkAllergy(user.id);
      await user.ok('post', `/plans/${draft.id}/dishes/remove`, wantFor(dayOf(draft, WEDNESDAY)));
    } finally {
      await RecipeModel.updateOne({ _id: recipeId }, { status: 'approved' });
    }
    const second = await withSides();
    const plan = await second.user.approve(second.plan.id);
    const { slot: slot2 } = sideOf(dayOf(plan, WEDNESDAY));
    const main = mainOf(plan, WEDNESDAY, slot2).recipeId;
    await RecipeModel.updateOne({ _id: main }, { status: 'retired' });
    try {
      await milkAllergy(second.user.id);
      const list = await second.user.ok('get', `/plans/${plan.id}/grocery-list`);
      await removeAndCheck(second.user, plan, list, WEDNESDAY);
    } finally {
      await RecipeModel.updateOne({ _id: main }, { status: 'approved' });
    }
  });

  it('waits while an order is in progress', async () => {
    const { user, plan: draft } = await withSides();
    const plan = await user.approve(draft.id);
    goTo(TUESDAY);
    await milkAllergy(user.id);
    await InstamartOrderModel.create({
      userId: user.id, planId: plan.id, previewId: plan.id, payment: 'upi', status: 'awaiting_payment', active: true,
      startedAt: clock, holdUntil: new Date(clock.getTime() + 60_000), expiresAt: new Date(clock.getTime() + 86_400_000),
    });
    expectError(await user.call('post', `/plans/${plan.id}/dishes/remove`, wantFor(dayOf(plan, TUESDAY))), 409, 'ORDER_IN_PROGRESS');
  });
});

describe('orders and carts', () => {
  const order = (user: { id: string; plan: Json }, extra: object) =>
    InstamartOrderModel.create({
      userId: user.id, planId: user.plan.id, previewId: user.plan.id, payment: 'upi', status: 'awaiting_payment', active: true,
      startedAt: clock, holdUntil: new Date(clock.getTime() + 60_000), expiresAt: new Date(clock.getTime() + 86_400_000), ...extra,
    });

  it('an order in progress stops every change. When it is finished, changes work again', async () => {
    const user = await approvedUser();
    const { undoId } = await user.ok('post', `${user.url}/swap`, LUNCH);
    const open = await order(user, {});
    expectError(await user.call('post', `${user.url}/swap`, LUNCH), 409, 'ORDER_IN_PROGRESS');
    expectError(await user.call('post', `${user.url}/undo`, { undoId }), 409, 'ORDER_IN_PROGRESS');
    await InstamartOrderModel.updateOne({ _id: open._id }, { $set: { status: 'placed' }, $unset: { active: 1 } });
    expect((await user.current()).groceryOrder).toBe('placed');
    await user.ok('post', `${user.url}/swap`, LUNCH);
    // An order that never got an answer does not lock the plan for ever.
    await order(user, { holdUntil: new Date(clock.getTime() - 1) });
    await user.ok('post', `${user.url}/swap`, LUNCH);
  });

  it('a cart preview from before a change is never filled, also after Undo. A new one is', async () => {
    const user = await approvedUser();
    const { preview, fill } = await cart(user);
    const old = await preview();
    const { undoId } = await user.ok('post', `${user.url}/swap`, LUNCH);
    mock.calls.length = 0;
    expectError(await fill(old), 409, 'PREVIEW_OUTDATED');
    await user.ok('post', `${user.url}/undo`, { undoId });
    expectError(await fill(old), 409, 'PREVIEW_OUTDATED');
    expect(mock.calls.filter((c) => c.name === 'updateCart')).toEqual([]);
    expect((await fill(await preview())).status).toBe(200);
  });

  it('a change while Swiggy is answering stops the fill before the cart changes', async () => {
    const user = await approvedUser();
    const { preview, fill } = await cart(user);
    const url = await preview();
    const getCart = mock.getCart.bind(mock);
    mock.getCart = async (token) => {
      await MealPlanModel.updateOne({ _id: user.plan.id }, { $inc: { 'grocery.version': 1 } });
      return getCart(token);
    };
    mock.calls.length = 0;
    expectError(await fill(url), 409, 'PREVIEW_OUTDATED');
    expect(mock.calls.filter((c) => c.name === 'updateCart')).toEqual([]);
  });

  it('a filled cart from before a change cannot be ordered', async () => {
    const user = await approvedUser();
    const { preview, fill } = await cart(user);
    const url = await preview();
    expect((await fill(url)).status).toBe(200);
    const { billId } = await user.ok('get', `${url}/bill`);
    await user.ok('post', `${user.url}/swap`, LUNCH);
    mock.calls.length = 0;
    expectError(await user.call('get', `${url}/bill`), 409, 'PREVIEW_OUTDATED');
    expectError(await user.call('post', `${url}/order`, { confirm: true, billId, paymentId: 'cash' }), 409, 'PREVIEW_OUTDATED');
    expect(mock.calls.filter((c) => c.name === 'checkout')).toEqual([]);
  });
});

describe('older plans', () => {
  it('approved before amounts were saved for each meal: it opens with its list, and asks for a new plan to change', async () => {
    const user = await approvedUser();
    const list = await user.list();
    await MealPlanModel.collection.updateOne({ _id: (await MealPlanModel.findById(user.plan.id))!._id }, { $unset: { 'grocery.byMeal': 1 } });
    const current = currentPlanResponseSchema.parse(await user.current());
    expect(current.days).toEqual(user.plan.days);
    expect(current.canChange).toBeUndefined();
    expect(await user.list()).toEqual(list);
    expectError(await user.call('post', `${user.url}/swap`, LUNCH), 409, 'PLAN_TOO_OLD');
    expect((await user.ok('post', '/plans', { replaceApproved: true })).weekStart).toBe(WEDNESDAY);
  });
});
