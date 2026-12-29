import { readFile } from 'node:fs/promises';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { currentPlanResponseSchema } from '@eat2goal/shared';
import { createApp } from '../../app.js';
import { GroceryItemModel } from '../../models/GroceryItem.js';
import { MealHistoryModel } from '../../models/MealHistory.js';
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

// The weekly budget and the grocery list, food at home, and hidden dishes. Made-up users and prices, sample recipes only.

const JWT_SECRET = 'test-jwt-secret-32-characters-long!!';
const MONDAY = '2026-06-15';
const TUESDAY = '2026-06-16';
const WEDNESDAY = '2026-06-17';
let clock = new Date(`${MONDAY}T06:00:00Z`);
let app: ReturnType<typeof createApp>;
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
  app = createApp({
    webOrigin: 'http://localhost:5173', logger: pino({ level: 'silent' }), isProduction: false, jwtSecret: JWT_SECRET,
    jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!', otpSecret: 'test-otp-secret-16c', smsProvider: new ConsoleSmsProvider(),
    goalParser: new MockGoalParser(), googleVerifier: new MockGoogleVerifier(), healthEncryptionKey: 'a'.repeat(64), now: () => clock,
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all([UserModel, ProfileModel, PantryModel, MealPlanModel, MealHistoryModel].map((m) => (m as typeof UserModel).deleteMany({})));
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
const previewOf = (user: Awaited<ReturnType<typeof newUser>>, planId: string) => user.ok('get', `/plans/${planId}/grocery-preview`);
const HIDDEN = [
  'Atta Ladoo', 'Atta Halwa with Doodh', 'Shengdana Chikki', 'Meethi Lassi', 'Meetha Doodh', 'Meetha Dahi with Kela', 'Dal Tadka', 'Palak Paneer', 'Chicken Curry',
];
/** A real shop price that makes every list expensive, only inside `run`. */
async function withPrices(factor: number, run: () => Promise<void>) {
  await GroceryItemModel.updateMany({}, { $mul: { pricePer100g: factor } });
  try {
    await run();
  } finally {
    await GroceryItemModel.updateMany({}, { $mul: { pricePer100g: 1 / factor } });
  }
}

describe('the plan is fitted to the grocery list', () => {
  it('Rs 2,000 for 1 person: the full packs fit, every day is on target, and there is enough variety', async () => {
    const user = await newUser({ weeklyBudgetInr: 2000 });
    const plan = await user.ok('post', '/plans');
    expect(currentPlanResponseSchema.safeParse(plan).success).toBe(true);
    const preview = await previewOf(user, plan.id);
    expect(preview).toMatchObject({ budgetInr: 2000 });
    expect(preview.totalCostInr).toBeLessThanOrEqual(2000);
    expect(plan.groceryAtBuild).toEqual({ totalInr: preview.totalCostInr, budgetInr: 2000 });
    expect(plan.days.every((d: Json) => d.checkPassed)).toBe(true);
    expect(new Set(plan.days.flatMap((d: Json) => d.meals).map((m: Json) => m.recipeId).filter(Boolean)).size).toBeGreaterThanOrEqual(18);
    // The list after approval has the same total
    await user.approve(plan.id);
    expect((await user.ok('get', `/plans/${plan.id}/grocery-list`)).totalCostInr).toBe(preview.totalCostInr);
  });

  it('a new plan has a weekly average close to the target, and a swap changes only its own meal', async () => {
    const user = await newUser({ weeklyBudgetInr: 4000 });
    let close = 0;
    let plan: Json;
    // Every plan has its own random seed, and now and then a week cannot get closer.
    for (let i = 0; i < 4; i++) {
      plan = await user.ok('post', '/plans');
      const { averages } = plan.summary;
      expect(averages.kcal).toBe(Math.round(plan.days.reduce((sum: number, d: Json) => sum + d.totals.kcal, 0) / 7));
      if (Math.abs(averages.kcal / plan.builtWith.calories - 1) <= 0.0305) close += 1;
    }
    expect(close).toBeGreaterThanOrEqual(2);
    const swapped = await user.ok('post', `/plans/${plan.id}/swap`, { date: TUESDAY, slot: 'lunch' });
    const others = (p: Json) => p.days.filter((d: Json) => d.date !== TUESDAY).map((d: Json) => d.meals);
    expect(others(swapped)).toEqual(others(plan));
  });

  it('nothing fits: the lowest total is saved, the targets are kept, and it can still be approved', async () => {
    await withPrices(20, async () => {
      const user = await newUser({ weeklyBudgetInr: 1000, allergens: ['peanut'] });
      const plan = await user.ok('post', '/plans');
      const { totalCostInr, budgetInr } = await previewOf(user, plan.id);
      expect(totalCostInr).toBeGreaterThan(budgetInr);
      expect(plan.groceryAtBuild).toEqual({ totalInr: totalCostInr, budgetInr: 1000 });
      expect(plan.days.every((d: Json) => d.checkPassed)).toBe(true);
      const ids = plan.days.flatMap((d: Json) => d.meals).map((m: Json) => m.recipeId).filter(Boolean);
      for (const r of await RecipeModel.find({ _id: { $in: ids } }).lean()) expect(r.computed.allergens, r.name).not.toContain('peanut');
      expect((await user.approve(plan.id)).status).toBe('approved');
    });
  });

  it('an old plan without the saved total still opens', async () => {
    const user = await newUser();
    const plan = await user.ok('post', '/plans');
    await MealPlanModel.updateOne({ _id: plan.id }, { $unset: { groceryAtBuild: 1 } });
    expect(await user.current()).not.toHaveProperty('groceryAtBuild');
  });
});

describe('food at home', () => {
  const LABELS = ['Atta', 'Rice', 'Toor dal', 'Moong dal', 'Masoor dal', 'Urad dal', 'Mustard oil', 'Sunflower oil', 'Ghee', 'Sugar'];

  it('has one button for each food, one shop pack each, and nothing is marked before the user does it', async () => {
    const user = await newUser();
    const { items } = await user.ok('get', '/pantry/staples');
    expect(items.map((i: Json) => i.label)).toEqual(LABELS);
    expect(new Set(items.map((i: Json) => i.foodId)).size).toBe(LABELS.length);
    for (const item of items) {
      expect(item.grams, item.label).toBe(0);
      const packs = (await GroceryItemModel.find({ foodIds: item.foodId }).lean()).flatMap((i) => i.packSizes.map((p) => p.grams));
      expect(item.packGrams, item.label).toBe(packs.length > 0 ? Math.min(...packs) : 1000);
    }
    expect(await PantryModel.countDocuments({ userId: user.id })).toBe(0);
  });

  it('shows what was saved, needs a login, and marked food makes the list cheaper', async () => {
    const user = await newUser({ weeklyBudgetInr: 3000 });
    const plan = await user.ok('post', '/plans');
    const before = (await previewOf(user, plan.id)).totalCostInr;
    const { items } = await user.ok('get', '/pantry/staples');
    await user.ok('put', '/pantry', { items: items.map((i: Json) => ({ foodId: i.foodId, grams: 5000 })) });
    expect((await user.ok('get', '/pantry/staples')).items.map((i: Json) => i.grams)).toEqual(LABELS.map(() => 5000));
    expect((await previewOf(user, plan.id)).totalCostInr).toBeLessThan(before);
    expect((await request(app).get('/api/v1/pantry/staples')).status).toBe(401);
  });
});

describe('a change of the plan', () => {
  it('answers with the new total and the budget, also for undo, so the app can warn', async () => {
    const user = await newUser({ weeklyBudgetInr: 2000 });
    const plan = await user.ok('post', '/plans');
    const { dishes } = await user.dishes(plan.id, 'add', TUESDAY, 'lunch', 'a');
    const after = await user.ok('post', `/plans/${plan.id}/dishes`, { date: TUESDAY, slot: 'lunch', recipeId: dishes.find((d: Json) => !d.blocked).recipeId });
    expect(after.groceryPreview).toEqual(await previewOf(user, plan.id));
    expect(after.groceryPreview.budgetInr).toBe(2000);
    const undone = await user.ok('post', `/plans/${plan.id}/undo`, { undoId: after.undoId });
    expect(undone.groceryPreview).toMatchObject({ budgetInr: 2000, totalCostInr: plan.groceryAtBuild.totalInr });
  });
});

describe('hidden dishes', () => {
  it('the sample data hides exactly the agreed dishes', async () => {
    const names = (await RecipeModel.find({ hidden: true }).lean()).map((r) => r.name.split(' (')[0]!);
    expect(names.sort()).toEqual([...HIDDEN].sort());
    expect((await RecipeModel.find({ hidden: true }).lean()).every((r) => r.status === 'approved')).toBe(true);
  });

  it('are not planned, offered, found in search, swapped in or pinned', async () => {
    const user = await newUser({ dietType: 'nonveg' });
    const hidden = await RecipeModel.find({ hidden: true });
    const ids = hidden.map((r) => r.id as string);
    const plan = await user.ok('post', '/plans');
    expect(plan.days.flatMap((d: Json) => d.meals).filter((m: Json) => ids.includes(m.recipeId))).toEqual([]);
    for (const recipe of hidden) {
      const slot = recipe.mealTypes[0]!;
      for (const change of ['swap', 'add']) {
        const found = (await user.dishes(plan.id, change, TUESDAY, slot, recipe.name.split(' (')[0])).dishes.map((d: Json) => d.recipeId);
        expect(found.filter((id: string) => ids.includes(id)), recipe.name).toEqual([]);
      }
      for (const path of ['swap', 'dishes']) {
        const answer = await user.call('post', `/plans/${plan.id}/${path}`, { date: TUESDAY, slot, recipeId: recipe.id });
        expect(answer.status, recipe.name).toBe(409);
      }
      expect((await user.call('put', '/profile/pinned-meals', { pinnedMeals: [{ recipeId: recipe.id, weekday: 1, slot }] })).status).toBe(400);
    }
    expect(await user.current()).toEqual(plan);
  }, 60_000);

  it('an old plan with one still opens, can be changed and approved, and its recipe opens', async () => {
    const user = await newUser();
    const plan = await user.ok('post', '/plans');
    const meal = mainOf(plan, WEDNESDAY, 'lunch');
    await RecipeModel.updateOne({ _id: meal.recipeId }, { hidden: true });
    try {
      expect(mainOf(await user.current(), WEDNESDAY, 'lunch').recipeId).toBe(meal.recipeId);
      expect((await user.ok('get', `/recipes/${meal.recipeId}`)).name).toBe(meal.name);
      await user.ok('post', `/plans/${plan.id}/swap`, { date: TUESDAY, slot: 'dinner' });
      const approved = await user.approve(plan.id);
      expect(mainOf(approved, WEDNESDAY, 'lunch').recipeId).toBe(meal.recipeId);
      expect((await user.ok('get', `/plans/${plan.id}/grocery-list`)).items.length).toBeGreaterThan(0);
    } finally {
      await RecipeModel.updateOne({ _id: meal.recipeId }, { $unset: { hidden: 1 } });
    }
  });
});
