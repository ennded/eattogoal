import { readFile } from 'node:fs/promises';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { pantryEstimateResponseSchema } from '@eat2goal/shared';
import { createApp } from '../../app.js';
import { FoodModel } from '../../models/Food.js';
import { GroceryItemModel } from '../../models/GroceryItem.js';
import { MealHistoryModel } from '../../models/MealHistory.js';
import { MealPlanModel } from '../../models/MealPlan.js';
import { PantryModel } from '../../models/Pantry.js';
import { ProfileModel } from '../../models/Profile.js';
import { UserModel } from '../../models/User.js';
import { importSampleData } from '../../seed.js';
import { MockGoalParser } from '../../services/goal/GoalParser.js';
import { MockGoogleVerifier } from '../../services/google/GoogleVerifier.js';
import { ConsoleSmsProvider } from '../../services/sms/SmsProvider.js';
import { startMongoMemory, stopMongoMemory } from '../../test/mongoMemory.js';
import { signAccessToken } from '../auth/jwtUtils.js';

// Food at home from week to week. Made-up users and mock prices only, in a database in memory.

const JWT_SECRET = 'test-jwt-secret-32-characters-long!!';
/** Week 1 is 15 to 21 June, week 2 is 22 to 28 June, week 3 starts on 29 June. */
const [MON, TUE, WED, THU, SAT, SUN] = ['15', '16', '17', '18', '20', '21'].map((d) => `2026-06-${d}`) as [string, string, string, string, string, string];
const WEEK2 = '2026-06-22';
const WEEK3 = '2026-06-29';
let clock: Date;
let app: ReturnType<typeof createApp>;
let phone = 0;
const foods = new Map<string, { name: string; category: string; shelf: number | null }>();

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
type Grams = Map<string, number>;

/** 6:00 in India: no meal of the day is over. */
const goTo = (date: string) => (clock = new Date(`${date}T00:30:00Z`));

beforeAll(async () => {
  await startMongoMemory();
  const read = async (name: string) => JSON.parse(await readFile(new URL(`../../../data/${name}.json`, import.meta.url), 'utf-8')) as unknown[];
  await importSampleData(
    { foods: await read('foods'), portionMeasures: await read('portionMeasures'), groceryItems: await read('groceryItems'), recipes: await read('recipes') },
    { approveRecipes: true },
  );
  await Promise.all([MealPlanModel.init(), MealHistoryModel.init(), PantryModel.init()]);
  const items = await GroceryItemModel.find().lean();
  for (const f of await FoodModel.find().lean()) {
    const shelf = items.filter((i) => i.foodIds.some((id) => id.equals(f._id))).map((i) => i.shelfLifeDays);
    foods.set(f._id.toString(), { name: f.name, category: f.category, shelf: shelf.length ? Math.min(...shelf) : null });
  }
}, 300_000);
afterAll(stopMongoMemory);
beforeEach(() => {
  goTo(MON);
  app = createApp({
    webOrigin: 'http://localhost:5173', logger: pino({ level: 'silent' }), isProduction: false, jwtSecret: JWT_SECRET,
    jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!', otpSecret: 'test-otp-secret-16c', smsProvider: new ConsoleSmsProvider(),
    goalParser: new MockGoalParser(), googleVerifier: new MockGoogleVerifier(), healthEncryptionKey: 'a'.repeat(64), now: () => clock,
  });
});
afterEach(async () => {
  await Promise.all([UserModel, ProfileModel, PantryModel, MealPlanModel, MealHistoryModel].map((m) => (m as typeof UserModel).deleteMany({})));
});

async function newUser() {
  const user = await UserModel.create({ phone: `+91991${String(++phone).padStart(7, '0')}`, role: 'user', tokenVersion: 0 });
  await ProfileModel.create({
    userId: user._id, mainGoal: 'eat_healthy', addOns: [], age: 30, sex: 'female', heightCm: 160, weightKg: 60,
    activityLevel: 'light', workoutDaysPerWeek: 2, dietType: 'veg', allergens: [], dislikes: [], foodStyle: 'home',
    region: 'pan_indian', weeklyBudgetInr: 3000, householdSize: 1, treatMealsPerWeek: 0, healthEligible: true,
    dataProcessingConsent: true, aboutYouComplete: true,
    targets: { calcVersion: '1.0.0', calories: 1800, protein: 70, fat: 50, carbs: 268, bmr: 1300, tdee: 1800 },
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
    estimate: async (): Promise<Json> => pantryEstimateResponseSchema.parse(await ok('get', '/pantry/estimate')),
    confirm: (estimate: Json, items: Json[] = estimate.items) =>
      ok('put', '/pantry/confirm', { asOf: estimate.asOf, items: items.map(({ foodId, grams }: Json) => ({ foodId, grams })) }),
    home: async (): Promise<Grams> => gramsOf((await ok('get', '/pantry')).items),
    list: (planId: string) => ok('get', `/plans/${planId}/grocery-list`),
    /** A new approved plan, and its grocery list. */
    week: async (body: object = {}) => {
      const plan = await ok('post', '/plans', body);
      const preview = await ok('get', `/plans/${plan.id}/grocery-preview`);
      await ok('post', `/plans/${plan.id}/approve`);
      return { id: plan.id as string, preview, list: await ok('get', `/plans/${plan.id}/grocery-list`) };
    },
  };
}

const gramsOf = (rows: Json[]): Grams => new Map(rows.map((r) => [r.foodId, r.grams]));
const packsOf = (list: Json): Grams => new Map(list.items.map((l: Json) => [l.foodId, Math.max(l.packGrams, l.toBuyGrams)]));
const isFresh = (id: string) => ['dairy', 'meat'].includes(foods.get(id)!.category) || (foods.get(id)!.shelf ?? 99) <= 7;
const idOf = (name: string) => [...foods].find(([, f]) => f.name === name)![0];

/** Grams of the meals of a saved plan on days before `until`. Worked out here again, not with the code under test. */
async function eaten(planId: string, until: string, from = '2000-01-01'): Promise<Grams> {
  const plan = await MealPlanModel.findById(planId).lean();
  const used: Grams = new Map();
  for (const row of plan!.grocery!.byMeal!) {
    const date = row.date.toISOString().slice(0, 10);
    if (date >= from && date < until) for (const n of row.needs) used.set(n.foodId.toString(), (used.get(n.foodId.toString()) ?? 0) + n.rawGrams);
  }
  return used;
}
function leftOf(home: Grams, bought: Grams, used: Grams): Grams {
  const left: Grams = new Map();
  for (const id of new Set([...home.keys(), ...bought.keys()])) {
    const grams = Math.max(0, (home.get(id) ?? 0) + (bought.get(id) ?? 0) - (used.get(id) ?? 0));
    if (grams > 0.05) left.set(id, grams);
  }
  return left;
}
function expectGrams(rows: Json[], expected: Grams) {
  expect(rows.map((r) => r.foodId).sort()).toEqual([...expected.keys()].sort());
  for (const row of rows) {
    expect(row.grams, foods.get(row.foodId)!.name).toBeCloseTo(expected.get(row.foodId)!, 0);
    expect(row.grams).toBeGreaterThan(0);
  }
}
const dry = (left: Grams): Grams => new Map([...left].filter(([id]) => !isFresh(id)));

describe('week 1 to week 2', () => {
  it('estimates what is left, saves nothing before the user confirms, and week 2 buys only what is missing', async () => {
    const user = await newUser();
    const rice = idOf('Rice');
    await user.ok('put', '/pantry', { items: [{ foodId: rice, grams: 200 }] });
    const week1 = await user.week();
    expect((await user.estimate()).due).toBe(false);

    goTo(WEEK2);
    const estimate = await user.estimate();
    expect(estimate).toMatchObject({ due: true, unchecked: true });
    expectGrams(estimate.items, dry(leftOf(new Map([[rice, 200]]), packsOf(week1.list), await eaten(week1.id, WEEK2))));
    expect(estimate.items.some((i: Json) => i.bought)).toBe(true);
    expect(await user.home()).toEqual(new Map([[rice, 200]]));

    await user.confirm(estimate);
    const home = gramsOf(estimate.items);
    expect(await user.home()).toEqual(home);
    const week2 = await user.week();
    for (const line of week2.list.items) expect(line.toBuyGrams, line.name).toBeCloseTo(Math.max(0, line.neededGrams - (home.get(line.foodId) ?? 0)), 1);
    expect(week2.list.items.some((l: Json) => l.pantryGrams > 0)).toBe(true);
    expect(week2.list.totalCostInr).toBe(week2.preview.totalCostInr);
    expect(week2.list.totalCostInr).toBeCloseTo(week2.list.items.reduce((sum: number, l: Json) => sum + (l.costInr ?? 0), 0), 1);
    // Without the leftovers the same plan costs more: the budget sees them.
    await PantryModel.updateOne({ userId: user.id }, { items: [] });
    expect((await user.list(week2.id)).totalCostInr).toBeGreaterThan(week2.list.totalCostInr);
  });

  it('the user can change an amount, and remove a food they did not buy', async () => {
    const user = await newUser();
    await user.week();
    goTo(WEEK2);
    const estimate = await user.estimate();
    const [first, removed, ...rest] = estimate.items;
    await user.confirm(estimate, [{ ...first, grams: 33 }, ...rest]);
    const home = await user.home();
    expect(home.get(first.foodId)).toBe(33);
    expect(home.has(removed.foodId)).toBe(false);
  });
});

describe('a week counts only once', () => {
  it('after a confirm, a second tap, a retry and a remake', async () => {
    const user = await newUser();
    await user.week();
    goTo(WEEK2);
    const estimate = await user.estimate();
    // Two taps at the same moment, for a user without a saved list
    await Promise.all([user.confirm(estimate), user.confirm(estimate)]);
    const home = await user.home();
    expect(home).toEqual(gramsOf(estimate.items));
    clock = new Date(clock.getTime() + 60_000);
    await user.confirm(estimate); // the answer was lost, and the app sends it again
    expect(await user.home()).toEqual(home);
    expect(await PantryModel.countDocuments({ userId: user.id })).toBe(1);

    expect(await user.estimate()).toMatchObject({ due: false, unchecked: false, items: [] });
    await user.ok('post', '/plans');
    await user.ok('post', '/plans'); // remake
    expect((await user.estimate()).due).toBe(false);
    expect(await user.home()).toEqual(home);
  });

  it('an older estimate never replaces a newer one, and the time cannot be in the future', async () => {
    const user = await newUser();
    await user.week();
    goTo(TUE);
    const old = await user.estimate();
    goTo(THU);
    await user.confirm(await user.estimate());
    const home = await user.home();
    const late = await user.call('put', '/pantry/confirm', { asOf: old.asOf, items: [] });
    expect([late.status, late.body.error.code]).toEqual([409, 'PANTRY_CHANGED']);
    const future = await user.call('put', '/pantry/confirm', { asOf: `${SAT}T00:00:00.000Z`, items: [] });
    expect([future.status, future.body.error.code]).toEqual([400, 'INVALID_TIME']);
    expect(await user.home()).toEqual(home);
  });

  it('meals between the estimate and a late confirm still count later', async () => {
    const user = await newUser();
    const week1 = await user.week();
    goTo(TUE);
    const estimate = await user.estimate();
    goTo(THU); // the app stayed open for two days
    await user.confirm(estimate);
    const list = await user.list(week1.id);
    const next = await user.estimate();
    expect(next.due).toBe(true);
    expectGrams(next.items, dry(leftOf(await user.home(), packsOf(list), await eaten(week1.id, THU, TUE))));
  });

  it('confirm, then keep the old plan: its list has only the meals to come, and what the user removed is bought again', async () => {
    const user = await newUser();
    const week1 = await user.week();
    goTo(THU);
    const estimate = await user.estimate();
    const need = await eaten(week1.id, WEEK2, THU);
    const removed = estimate.items.find((i: Json) => need.has(i.foodId));
    await user.confirm(estimate, estimate.items.filter((i: Json) => i !== removed));
    const draft = await user.ok('post', '/plans', { replaceApproved: true });
    await user.ok('delete', `/plans/${draft.id}`);

    const list = await user.list(week1.id);
    expect(list.mealsLeftOnly).toBe(true);
    expectGrams(list.items.map((l: Json) => ({ foodId: l.foodId, grams: l.neededGrams })), need);
    expect(list.items.find((l: Json) => l.foodId === removed.foodId)).toMatchObject({ pantryGrams: 0, toBuyGrams: expect.closeTo(need.get(removed.foodId)!, 0) });
    // At the end of the week only what happened after the check is counted
    goTo(WEEK2);
    expectGrams((await user.estimate()).items, dry(leftOf(await user.home(), packsOf(list), need)));
  });
});

describe('a plan that changes in the middle of the week', () => {
  it('a new plan from Friday: only its own list counts after that', async () => {
    const user = await newUser();
    const week1 = await user.week();
    goTo(THU);
    const estimate = await user.estimate();
    expectGrams(estimate.items, dry(leftOf(new Map(), packsOf(week1.list), await eaten(week1.id, THU))));
    await user.confirm(estimate);
    const next = await user.week({ replaceApproved: true });
    expect(next.list.restOfDay).toBe(THU);
    expect((await user.estimate()).due).toBe(false);
    goTo(WEEK2);
    expectGrams((await user.estimate()).items, dry(leftOf(await user.home(), packsOf(next.list), await eaten(next.id, WEEK2))));
  });

  it('a swap: the user may have shopped before it, so the larger of the two lists counts for each food', async () => {
    const user = await newUser();
    const week1 = await user.week();
    goTo(TUE);
    for (const slot of ['lunch', 'dinner']) await user.ok('post', `/plans/${week1.id}/swap`, { date: THU, slot });
    const now = packsOf(await user.list(week1.id));
    const bought = packsOf(week1.list);
    for (const [id, grams] of now) bought.set(id, Math.max(grams, bought.get(id) ?? 0));
    goTo(WEEK2);
    expectGrams((await user.estimate()).items, dry(leftOf(new Map(), bought, await eaten(week1.id, WEEK2))));
  });
});

describe('a swap after the food was checked', () => {
  it('"Also buy" compares with the list after the check, not with the one from the approval', async () => {
    const user = await newUser();
    const week1 = await user.week();
    goTo(THU);
    const estimate = await user.estimate();
    await user.confirm(estimate, []); // the user bought nothing
    const before = packsOf(await user.list(week1.id));
    const answer = await user.ok('post', `/plans/${week1.id}/swap`, { date: SAT, slot: 'lunch' });
    expect(answer.groceryList.mealsLeftOnly).toBe(true);
    expect(answer.groceryList).toEqual(await user.list(week1.id));
    const missing = new Map(answer.groceryList.items.map((l: Json) => [l.foodId, l.toBuyGrams - (before.get(l.foodId) ?? 0)] as [string, number]).filter(([, g]: [string, number]) => g > 0.05)) as Grams;
    expectGrams(answer.alsoBuy, missing);
  });
});

describe('fresh food', () => {
  it('is never carried over or offered for a new week, also not when it was saved at home', async () => {
    const user = await newUser();
    await user.ok('put', '/pantry', { items: ['Milk', 'Paneer', 'Spinach'].map((name) => ({ foodId: idOf(name), grams: 9000 })) });
    await user.week();
    for (const day of [SUN, WEEK2]) {
      goTo(day); // on the last day a new plan starts tomorrow: that is a new week too
      const estimate = await user.estimate();
      expect(estimate.due).toBe(true);
      expect(estimate.fridge).toEqual([]);
      expect(estimate.items.filter((i: Json) => isFresh(i.foodId))).toEqual([]);
      expect(estimate.notCounted).toHaveLength(new Set(estimate.notCounted).size);
      expect(estimate.notCounted.length).toBeGreaterThanOrEqual(3);
    }
  });

  it.each([[TUE, 1], [WED, 2], [SAT, 5]])('in the middle of the week, on %s: only what is left and still good is offered', async (day, age) => {
    const user = await newUser();
    const week1 = await user.week();
    goTo(day);
    const estimate = await user.estimate();
    const left = leftOf(new Map(), packsOf(week1.list), await eaten(week1.id, day));
    expectGrams(estimate.fridge, new Map([...left].filter(([id]) => isFresh(id) && age < foods.get(id)!.shelf!)));
    expect(estimate.items.filter((i: Json) => isFresh(i.foodId))).toEqual([]);
  });

  it('counts only when the user taps it, and does not get younger with a second check', async () => {
    const user = await newUser();
    const tomato = idOf('Tomato'); // keeps 5 days
    await user.ok('put', '/pantry', { items: [{ foodId: tomato, grams: 9000 }] });
    await user.week();
    goTo(TUE);
    const first = await user.estimate();
    const offered = first.fridge.find((f: Json) => f.foodId === tomato);
    expect(offered).toBeDefined();
    await user.confirm(first);
    expect((await user.home()).has(tomato)).toBe(false);

    await user.confirm(first, [...first.items, offered]);
    expect((await user.home()).get(tomato)).toBe(offered.grams);
    goTo(THU);
    const second = await user.estimate();
    expect(second.fridge.map((f: Json) => f.foodId)).toContain(tomato);
    await user.confirm(second, [...second.items, second.fridge.find((f: Json) => f.foodId === tomato)]);
    goTo(SAT); // 5 days after Monday, but only 2 after the last check
    const third = await user.estimate();
    expect(third.fridge.map((f: Json) => f.foodId)).not.toContain(tomato);
    expect(third.notCounted.join()).toMatch(/Tomato/);
  });
});

describe('Skip', () => {
  it('keeps the saved amounts, and the new list stays marked as not checked', async () => {
    const user = await newUser();
    const rice = idOf('Rice');
    await user.ok('put', '/pantry', { items: [{ foodId: rice, grams: 200 }] });
    await user.week();
    goTo(WEEK2);
    await user.estimate();
    await user.ok('post', '/plans'); // Skip sends nothing
    expect(await user.home()).toEqual(new Map([[rice, 200]]));
    expect((await user.estimate()).unchecked).toBe(true);
  });

  it('week 3 after a Skip in week 2: only week 2 counts, nothing twice, and nothing is below zero', async () => {
    const user = await newUser();
    const [rice, sugar] = [idOf('Rice'), idOf('Sugar')];
    const saved = new Map([[rice, 200], [sugar, 1]]);
    await user.ok('put', '/pantry', { items: [...saved].map(([foodId, grams]) => ({ foodId, grams })) });
    await user.week();
    goTo(WEEK2);
    const skipped = await user.estimate();
    const week2 = await user.week();
    expect((await user.estimate()).due).toBe(false);

    goTo(WEEK3);
    const estimate = await user.estimate();
    expectGrams(estimate.items, dry(leftOf(saved, packsOf(week2.list), await eaten(week2.id, WEEK3))));
    await user.confirm(estimate);
    for (const [id, grams] of await user.home()) expect(grams, id).toBeGreaterThan(0);
    // The estimate of week 1 is too late now, and nothing is left to count
    expect((await user.call('put', '/pantry/confirm', { asOf: skipped.asOf, items: [] })).status).toBe(409);
    expect((await user.estimate()).due).toBe(false);
    const week3 = await user.week();
    for (const line of week3.list.items) expect(line.toBuyGrams, line.name).toBeGreaterThanOrEqual(0);
  });
});

describe('when the food was checked', () => {
  it('a check today is enough. A day later the new list is marked again', async () => {
    const user = await newUser();
    await user.week();
    goTo(WED);
    await user.confirm(await user.estimate());
    clock = new Date(`${WED}T12:00:00Z`); // 17:30 in India: breakfast and lunch are over
    expect(await user.estimate()).toMatchObject({ due: true, unchecked: false });
    goTo(THU);
    expect(await user.estimate()).toMatchObject({ due: true, unchecked: true });
  });

  it('an older plan without grams for each meal counts once, after the week', async () => {
    const user = await newUser();
    const week1 = await user.week();
    await MealPlanModel.updateOne({ _id: week1.id }, { $unset: { 'grocery.byMeal': 1 } });
    goTo(THU);
    expect((await user.estimate()).due).toBe(false);
    goTo(WEEK2);
    const estimate = await user.estimate();
    expect(estimate.due).toBe(true);
    await user.confirm(estimate);
    expect((await user.estimate()).due).toBe(false);
  });

  it('needs a login, and never shows the food of another user', async () => {
    const [user, other] = [await newUser(), await newUser()];
    await user.week();
    goTo(WEEK2);
    expect(await other.estimate()).toMatchObject({ due: false, items: [], fridge: [], notCounted: [] });
    expect((await request(app).get('/api/v1/pantry/estimate')).status).toBe(401);
    expect((await request(app).put('/api/v1/pantry/confirm')).status).toBe(401);
  });
});
