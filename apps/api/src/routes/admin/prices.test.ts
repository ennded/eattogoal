import { readFile } from 'node:fs/promises';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { USDA_CUP_GRAMS, groceryListResponseSchema, priceListResponseSchema } from '@eat2goal/shared';
import { createApp } from '../../app.js';
import { FoodModel } from '../../models/Food.js';
import { GroceryItemModel } from '../../models/GroceryItem.js';
import { MealPlanModel } from '../../models/MealPlan.js';
import { PantryModel } from '../../models/Pantry.js';
import { ProfileModel } from '../../models/Profile.js';
import { RecipeModel } from '../../models/Recipe.js';
import { UserModel } from '../../models/User.js';
import { importSampleData } from '../../seed.js';
import { MockGoalParser } from '../../services/goal/GoalParser.js';
import { MockGoogleVerifier } from '../../services/google/GoogleVerifier.js';
import { ConsoleSmsProvider } from '../../services/sms/SmsProvider.js';
import { startMongoMemory, stopMongoMemory } from '../../test/mongoMemory.js';
import { signAccessToken } from '../auth/jwtUtils.js';

// The admin Prices page, and what a new price does to a saved plan. Made-up users and prices only.

const JWT_SECRET = 'test-jwt-secret-32-characters-long!!';
const START = '2026-06-15T06:00:00Z';
let clock = new Date(START);
let app: ReturnType<typeof createApp>;
let phone = 0;
let saved: Awaited<ReturnType<typeof readItems>>;

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const readItems = () => GroceryItemModel.find().lean();
const read = async (name: string) => JSON.parse(await readFile(new URL(`../../../data/${name}.json`, import.meta.url), 'utf-8'));

beforeAll(async () => {
  await startMongoMemory();
  await importSampleData(
    { foods: await read('foods'), portionMeasures: await read('portionMeasures'), groceryItems: await read('groceryItems'), recipes: await read('recipes') },
    { approveRecipes: true },
  );
  saved = await readItems();
}, 300_000);
afterAll(stopMongoMemory);
beforeEach(() => {
  clock = new Date(START);
  app = createApp({
    webOrigin: 'http://localhost:5173', logger: pino({ level: 'silent' }), isProduction: false, jwtSecret: JWT_SECRET,
    jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!', otpSecret: 'test-otp-secret-16c', smsProvider: new ConsoleSmsProvider(),
    goalParser: new MockGoalParser(), googleVerifier: new MockGoogleVerifier(), healthEncryptionKey: 'a'.repeat(64), now: () => clock,
  });
});
afterEach(async () => {
  await Promise.all([UserModel, ProfileModel, PantryModel, MealPlanModel, GroceryItemModel].map((m) => (m as typeof UserModel).deleteMany({})));
  await GroceryItemModel.insertMany(saved);
});

const later = (days: number) => (clock = new Date(new Date(START).getTime() + days * 86_400_000));
async function login(role: 'admin' | 'user') {
  const user = await UserModel.create({ phone: `+91880${String(++phone).padStart(7, '0')}`, role, tokenVersion: 0 });
  const token = signAccessToken(user._id.toString(), role, JWT_SECRET);
  const call = (method: 'get' | 'post' | 'put' | 'patch', path: string, body?: object) => {
    const r = request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`);
    return body ? r.send(body) : r;
  };
  const ok = async (...args: Parameters<typeof call>): Promise<Json> => {
    const response = await call(...args);
    expect(response.status, JSON.stringify(response.body)).toBeLessThan(300);
    return response.body;
  };
  return { id: user._id.toString(), call, ok };
}
const itemOf = async (foodName: string) => (await GroceryItemModel.findOne({ foodIds: (await FoodModel.findOne({ name: foodName }).lean())!._id }).lean())!;
const rowOf = async (admin: Awaited<ReturnType<typeof login>>, foodName: string): Promise<Json> => {
  const id = (await itemOf(foodName))._id.toString();
  return (await admin.ok('get', '/admin/prices')).items.find((r: Json) => r.id === id);
};
const pack = (amount: unknown, unit: string, priceInr: unknown) => ({ packs: [{ amount, unit, priceInr }] });

describe('who may use it', () => {
  it('admins only', async () => {
    const user = await login('user');
    const id = (await itemOf('Rice'))._id.toString();
    for (const [method, path] of [['get', '/admin/prices'], ['put', `/admin/prices/${id}`], ['post', `/admin/prices/${id}/still-correct`]] as const) {
      expect((await user.call(method, path, method === 'put' ? pack(1, 'kg', 60) : undefined)).status).toBe(403);
      expect((await request(app)[method](`/api/v1${path}`)).status).toBe(401);
    }
    expect((await itemOf('Rice')).priceSource).toBe('mock');
  });
});

describe('GET /admin/prices', () => {
  it('has every item; the prices we ship are all samples', async () => {
    const admin = await login('admin');
    const body = priceListResponseSchema.parse(await admin.ok('get', '/admin/prices'));
    expect(body.items).toHaveLength(86);
    expect(body.items.every((r) => r.status === 'sample' && r.checkedOn === null)).toBe(true);
    expect(body.foodsWithoutPrice).toEqual([]);
    expect(await rowOf(admin, 'Egg')).toMatchObject({ units: ['piece'], maxAgeDays: 7, packs: [{ amount: 12, unit: 'piece', priceInr: 72 }] });
    expect(await rowOf(admin, 'Rohu')).toMatchObject({ maxAgeDays: 7 });
    expect(await rowOf(admin, 'Toor Dal')).toMatchObject({ units: ['g', 'kg'], maxAgeDays: 30, gramsPerMl: null });
  });
});

describe('PUT /admin/prices/:id', () => {
  it('saves a real price with today as its date, in the units shops use', async () => {
    const admin = await login('admin');
    const save = async (food: string, body: object) => admin.ok('put', `/admin/prices/${(await itemOf(food))._id}`, body);
    expect(await save('Egg', pack(30, 'piece', 210))).toMatchObject({ status: 'ok', checkedOn: '2026-06-15', itemName: 'Eggs 30 Pack', pricePer100g: 14, packs: [{ label: '30 eggs', grams: 1500, priceInr: 210 }] });
    expect(await save('Milk', pack(500, 'ml', 30))).toMatchObject({ itemName: 'Milk 500 ml Pack', packs: [{ label: '500 ml', grams: 515.5, amount: 500, unit: 'ml' }] });
    expect(await save('Mustard Oil', pack(1, 'l', 180))).toMatchObject({ packs: [{ label: '1 litre', grams: 921 }] });
    expect(await save('Rice', { packs: [{ amount: 5, unit: 'kg', priceInr: 300 }, { amount: 1, unit: 'kg', priceInr: 70 }] })).toMatchObject({
      pricePer100g: 7, itemName: 'Rice 1kg or 5kg Pack', packs: [{ grams: 1000, priceInr: 70 }, { grams: 5000, priceInr: 300 }],
    });
    expect((await itemOf('Egg')).priceSource).toBe('manual');
  });

  it('only a new price keeps the name and the label of the pack', async () => {
    const admin = await login('admin');
    const before = await itemOf('Guava');
    expect(await admin.ok('put', `/admin/prices/${before._id}`, pack(150, 'g', 15))).toMatchObject({ itemName: before.name, packs: [{ label: '1 piece', grams: 150 }], pricePer100g: 10 });
  });

  it('recalculates recipe costs and nothing else in the recipe', async () => {
    const admin = await login('admin');
    const item = await itemOf('Toor Dal');
    const find = () => RecipeModel.findOne({ 'ingredients.foodId': item.foodIds[0] }).sort({ _id: 1 }).lean();
    const before = (await find())!;
    try {
      await admin.ok('put', `/admin/prices/${item._id}`, pack(1, 'kg', 500));
      const after = (await find())!;
      expect(after.computed.costPerServing).toBeGreaterThan(before.computed.costPerServing);
      expect(after.computed.nutrition).toEqual(before.computed.nutrition);
    } finally {
      await admin.ok('put', `/admin/prices/${item._id}`, pack(1, 'kg', 120));
    }
  });

  it('refuses bad input and changes nothing', async () => {
    const admin = await login('admin');
    const before = JSON.stringify(await readItems());
    const bad: [string, object][] = [
      ['Rice', pack(1, 'kg', 0)], ['Rice', pack(1, 'kg', -5)], ['Rice', pack(0, 'kg', 60)], ['Rice', pack(-1, 'kg', 60)], ['Rice', pack(1, 'kg', '60')], ['Rice', pack(1, 'kg', null)],
      ['Rice', pack(26, 'kg', 900)], ['Rice', pack(1, 'kg', 10_001)], ['Rice', pack(0.5, 'g', 1)],
      ['Rice', pack(1, 'g', 60)], // Rs 6,000 per 100 g: grams typed in place of kg
      ['Rice', pack(1, 'l', 60)], ['Rice', pack(1, 'bag', 60)], ['Rice', { packs: [] }], ['Rice', {}],
      ['Rice', { packs: [{ amount: 1, unit: 'kg', priceInr: 60 }, { amount: 1000, unit: 'g', priceInr: 65 }] }],
      ['Egg', pack(600, 'g', 72)], ['Egg', pack(6.5, 'piece', 40)],
    ];
    for (const [food, body] of bad) {
      expect((await admin.call('put', `/admin/prices/${(await itemOf(food))._id}`, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await admin.call('put', '/admin/prices/507f1f77bcf86cd799439011', pack(1, 'kg', 60))).status).toBe(404);
    expect(JSON.stringify(await readItems())).toBe(before);
  });

  it('the older grocery item routes have the same limits, date a real price and drop old pack prices', async () => {
    const admin = await login('admin');
    const { _id } = await itemOf('Rice');
    for (const body of [{ pricePer100g: 0 }, { pricePer100g: 1001 }, { packSizes: [{ label: 'x', grams: 0 }] }, { packSizes: [{ label: 'x', grams: 25_001 }] }]) {
      expect((await admin.call('patch', `/admin/grocery-items/${_id}`, body)).status).toBe(400);
    }
    await admin.ok('put', `/admin/prices/${_id}`, pack(1, 'kg', 70));
    later(3);
    await admin.ok('patch', `/admin/grocery-items/${_id}`, { pricePer100g: 9 });
    expect(await rowOf(admin, 'Rice')).toMatchObject({ checkedOn: '2026-06-18', packs: [{ priceInr: 90 }] });
  });
});

describe('old prices and "Still correct"', () => {
  it('tomato is old after 7 days and dal after 30, and "Still correct" changes only the date', async () => {
    const admin = await login('admin');
    const ids = { Tomato: (await itemOf('Tomato'))._id, 'Toor Dal': (await itemOf('Toor Dal'))._id };
    await admin.ok('put', `/admin/prices/${ids.Tomato}`, pack(1, 'kg', 40));
    await admin.ok('put', `/admin/prices/${ids['Toor Dal']}`, pack(1, 'kg', 120));
    const statuses = async () => [(await rowOf(admin, 'Tomato')).status, (await rowOf(admin, 'Toor Dal')).status];
    later(7);
    expect(await statuses()).toEqual(['ok', 'ok']);
    later(8);
    expect(await statuses()).toEqual(['old', 'ok']);

    const plain = ({ priceCheckedAt: _date, updatedAt: _at, __v, ...rest }: Json) => rest;
    const before = await itemOf('Tomato');
    expect(await admin.ok('post', `/admin/prices/${ids.Tomato}/still-correct`)).toMatchObject({ status: 'ok', checkedOn: '2026-06-23' });
    const after = await itemOf('Tomato');
    expect(plain(after)).toEqual(plain(before));
    expect(after.priceCheckedAt).toEqual(clock);

    later(31);
    expect(await statuses()).toEqual(['old', 'old']);
  });

  it('is refused for a sample', async () => {
    const admin = await login('admin');
    const { _id } = await itemOf('Tomato');
    const response = await admin.call('post', `/admin/prices/${_id}/still-correct`);
    expect([response.status, response.body.error.code]).toEqual([409, 'SAMPLE_PRICE']);
    expect((await itemOf('Tomato')).priceCheckedAt).toBeUndefined();
  });
});

describe('a saved plan after a price change', () => {
  async function planUser() {
    const user = await login('user');
    await ProfileModel.create({
      userId: user.id, mainGoal: 'eat_healthy', addOns: [], age: 30, sex: 'female', heightCm: 160, weightKg: 60, activityLevel: 'light', workoutDaysPerWeek: 2,
      dietType: 'veg', allergens: [], dislikes: [], foodStyle: 'home', region: 'pan_indian', weeklyBudgetInr: 3000, householdSize: 1, treatMealsPerWeek: 0,
      healthEligible: true, dataProcessingConsent: true, aboutYouComplete: true, targets: { calcVersion: '1.0.0', calories: 1800, protein: 70, fat: 50, carbs: 268, bmr: 1300, tdee: 1800 },
    });
    const plan = await user.ok('post', '/plans');
    await user.ok('post', `/plans/${plan.id}/approve`);
    return { user, list: async (): Promise<Json> => groceryListResponseSchema.parse(await user.ok('get', `/plans/${plan.id}/grocery-list`)), meals: async () => (await user.ok('get', '/plans/current')).days };
  }

  it('keeps its meals, grams and food at home; only the estimate changes, also when the pack and the name change', async () => {
    const admin = await login('admin');
    const { user, list, meals } = await planUser();
    const first = await list();
    expect(first.prices).toMatchObject({ oldestOn: null, sampleCount: first.prices.pricedCount, oldCount: 0 });
    expect(first.prices.lowInr).toBeLessThan(first.totalCostInr);
    expect(first.prices.highInr).toBeGreaterThan(first.totalCostInr);

    const line = first.items.find((i: Json) => i.toBuyGrams > 20 && i.itemName)!;
    await user.ok('put', '/pantry', { items: [{ foodId: line.foodId, grams: 10 }] }); // "I have this"
    const [mealsBefore, before, pantryBefore] = [await meals(), await list(), await user.ok('get', '/pantry')];

    const item = (await GroceryItemModel.findOne({ foodIds: line.foodId }).lean())!;
    const row = (await admin.ok('get', '/admin/prices')).items.find((r: Json) => r.id === item._id.toString());
    const size = row.units.includes('piece') ? [30, 'piece'] : [770, 'g'];
    await admin.ok('put', `/admin/prices/${item._id}`, pack(size[0], size[1] as string, 999));
    expect((await GroceryItemModel.findById(item._id).lean())!.name).not.toBe(item.name);

    const after = await list();
    expect(await meals()).toEqual(mealsBefore);
    expect(await user.ok('get', '/pantry')).toEqual(pantryBefore);
    const amounts = (l: Json) => l.items.map((i: Json) => [i.foodId, i.name, i.neededGrams, i.pantryGrams, i.toBuyGrams]);
    expect(amounts(after)).toEqual(amounts(before));
    expect(after.items.find((i: Json) => i.foodId === line.foodId)).toMatchObject({ isEstimate: false, priceCheckedOn: '2026-06-15', pantryGrams: 10 });
    expect(after.totalCostInr).not.toBe(before.totalCostInr);
    expect(after.prices).toMatchObject({ oldestOn: '2026-06-15', sampleCount: before.prices.sampleCount - 1 });
  });
});

describe('volume weights', () => {
  it('are the USDA numbers of data/usdaWeights.json', async () => {
    const { weights } = await read('usdaWeights');
    for (const [food, cup] of Object.entries(USDA_CUP_GRAMS)) {
      expect(weights.find((w: Json) => w.food === food && w.grams.cup && w.fdcId)?.grams.cup, food).toBe(cup);
    }
  });
});
