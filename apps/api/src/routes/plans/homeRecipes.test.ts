import { readFile } from 'node:fs/promises';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { createApp } from '../../app.js';
import { FoodModel } from '../../models/Food.js';
import { MealHistoryModel } from '../../models/MealHistory.js';
import { MealPlanModel } from '../../models/MealPlan.js';
import { ProfileModel } from '../../models/Profile.js';
import { RecipeModel } from '../../models/Recipe.js';
import { UserModel } from '../../models/User.js';
import { importSampleData } from '../../seed.js';
import { MockGoalParser } from '../../services/goal/GoalParser.js';
import { MockGoogleVerifier } from '../../services/google/GoogleVerifier.js';
import { ConsoleSmsProvider } from '../../services/sms/SmsProvider.js';
import { startMongoMemory, stopMongoMemory } from '../../test/mongoMemory.js';
import { signAccessToken } from '../auth/jwtUtils.js';

// Home recipes with their sides, through the API. All users are made up.
const JWT_SECRET = 'test-jwt-secret-32-characters-long!!';
const MONDAY = '2026-06-15';
/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
let app: ReturnType<typeof createApp>;
let phone = 0;

beforeAll(async () => {
  await startMongoMemory();
  const read = async (name: string) => JSON.parse(await readFile(new URL(`../../../data/${name}.json`, import.meta.url), 'utf-8')) as unknown[];
  await importSampleData(
    { foods: await read('foods'), portionMeasures: await read('portionMeasures'), groceryItems: await read('groceryItems'), recipes: [...(await read('recipes')), ...(await read('realRecipes'))] },
    { approveRecipes: true },
  );
  await Promise.all([MealPlanModel.init(), MealHistoryModel.init()]);
  app = createApp({
    webOrigin: 'http://localhost:5173', logger: pino({ level: 'silent' }), isProduction: false, jwtSecret: JWT_SECRET, jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!',
    otpSecret: 'test-otp-secret-16c', smsProvider: new ConsoleSmsProvider(), goalParser: new MockGoalParser(), googleVerifier: new MockGoogleVerifier(),
    healthEncryptionKey: 'a'.repeat(64), now: () => new Date('2026-06-14T06:00:00Z'),
  });
}, 300_000);
afterAll(stopMongoMemory);
afterEach(async () => {
  await Promise.all([UserModel, ProfileModel, MealPlanModel, MealHistoryModel].map((m) => (m as typeof UserModel).deleteMany({})));
});

const recipeNamed = async (start: string) => (await RecipeModel.findOne({ name: new RegExp(`^${start} \\(`), source: { $exists: true } }))!;

/** A user with one home recipe pinned on Monday lunch. */
async function userWith(dish: string, extra: Record<string, unknown> = {}) {
  const user = await UserModel.create({ phone: `+91771${String(++phone).padStart(7, '0')}`, role: 'user', tokenVersion: 0 });
  const recipe = await recipeNamed(dish);
  await ProfileModel.create({
    userId: user._id, mainGoal: 'eat_healthy', addOns: [], age: 30, sex: 'female', heightCm: 160, weightKg: 60, activityLevel: 'light', workoutDaysPerWeek: 2,
    dietType: 'veg', allergens: [], dislikes: [], foodStyle: 'home', region: 'maharashtrian', weeklyBudgetInr: 3000, householdSize: 2, treatMealsPerWeek: 0,
    healthEligible: true, dataProcessingConsent: true, aboutYouComplete: true, targets: { calcVersion: '1.0.0', calories: 1800, protein: 70, fat: 50, carbs: 268, bmr: 1300, tdee: 1800 },
    pinnedMeals: [{ recipeId: recipe._id, slot: 'lunch', weekday: 0 }], ...extra,
  });
  const token = signAccessToken(user._id.toString(), 'user', JWT_SECRET);
  const call = (method: 'get' | 'post', path: string, body?: object) => {
    const r = request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`);
    return body ? r.send(body) : r;
  };
  const response = await call('post', '/plans');
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  const plan: Json = response.body;
  return { id: user._id, recipe, call, plan, meal: mondayLunch(plan) };
}
const mondayLunch = (plan: Json): Json => plan.days.find((d: Json) => d.weekday === 0).meals.find((m: Json) => m.slot === 'lunch' && m.kind === 'recipe');

describe('a home recipe with sides', () => {
  it('is one meal in the plan, and the recipe screen shows each part with the same numbers', async () => {
    const { call, meal, recipe } = await userWith('Tomato Bhaji');
    expect(meal.recipeId).toBe(recipe.id);
    expect(meal.sides[0]).toBe('poli');
    expect(meal.name).toMatch(/^Tomato Bhaji with \d poli/);

    const { status, body } = await call('get', `/recipes/${recipe.id}?sides=${meal.sides.join(',')}`);
    expect(status).toBe(200);
    expect(Math.abs(body.nutrition.kcal * meal.portion - meal.kcal)).toBeLessThanOrEqual(2);
    expect(Math.abs(body.nutrition.protein * meal.portion - meal.protein)).toBeLessThanOrEqual(0.3);
    expect(body.parts.map((p: Json) => p.name).slice(0, 2)).toEqual([recipe.name, 'Poli']);
    expect(body.parts[1]).toMatchObject({ pieces: 2, ingredients: [{ rawGrams: 60 }] });
    expect(body.allergens).toContain('gluten');
    expect(body.source).toEqual({ name: recipe.source!.name, url: recipe.source!.url });
    // The dish alone, as an added dish has it.
    const alone = (await call('get', `/recipes/${recipe.id}`)).body;
    expect(alone.parts).toBeUndefined();
    expect(alone.nutrition.kcal).toBe(recipe.computed.nutrition.kcal);
  });

  it('refuses a side that does not exist', async () => {
    const { call, recipe } = await userWith('Tomato Bhaji');
    for (const sides of ['pizza', 'rice,dal,curd', '']) expect((await call('get', `/recipes/${recipe.id}?sides=${sides}`)).status, sides).toBe(400);
  });

  it('when the food of a side is gone, the plan still warns and the recipe is refused', async () => {
    const { id, call, recipe, meal } = await userWith('Dhobli Mirchi Peeth Perun');
    expect(meal.sides[0]).toBe('poli');
    await ProfileModel.updateOne({ userId: id }, { allergens: ['gluten'] });
    await FoodModel.updateOne({ name: 'Wheat Flour (Atta)' }, { name: 'Renamed flour' });
    try {
      expect(mondayLunch((await call('get', '/plans/current')).body).allergyAlert).toEqual(['gluten']);
      expect((await call('get', `/recipes/${recipe.id}?sides=poli`)).status).toBe(404);
    } finally {
      await FoodModel.updateOne({ name: 'Renamed flour' }, { name: 'Wheat Flour (Atta)' });
    }
  });

  it('the dal side is marked as our own amount', async () => {
    const { call, recipe } = await userWith('Tomato Bhaji');
    const { body } = await call('get', `/recipes/${recipe.id}?sides=poli,dal`);
    expect(body.parts.map((p: Json) => p.ownAmount)).toEqual([undefined, undefined, true]);
    expect(body.parts[2].ingredients.map((i: Json) => i.rawGrams)).toEqual([30, 3]);
  });

  it('the grocery list has the flour of the bhakri', async () => {
    const { call, plan, meal } = await userWith('Pithla');
    expect(meal.sides[0]).toBe('bhakri');
    expect((await call('post', `/plans/${plan.id}/approve`)).status).toBe(200);
    const saved = (await MealPlanModel.findById(plan.id).lean())!;
    const jowar = (await call('get', `/recipes/${meal.recipeId}?sides=bhakri`)).body.parts[1].ingredients[0].foodId;
    const need = saved.grocery!.needs.find((n) => n.foodId.toString() === jowar);
    expect(need!.rawGrams).toBeGreaterThanOrEqual(60 * meal.portion * 2 - 1); // 2 people
  });

  it('a gluten allergy gets bhakri, and an allergy added later warns about the roti that was saved', async () => {
    const safe = await userWith('Dhobli Mirchi Peeth Perun', { allergens: ['gluten'] });
    expect(safe.meal.recipeId).toBe(safe.recipe.id);
    expect(safe.meal.sides[0]).toBe('bhakri');
    expect(safe.plan.days.flatMap((d: Json) => d.meals).filter((m: Json) => m.sides?.some((s: string) => s === 'roti' || s === 'poli'))).toEqual([]);

    const later = await userWith('Dhobli Mirchi Peeth Perun');
    expect(later.meal.sides[0]).toBe('poli');
    expect(later.meal.allergyAlert).toBeUndefined();
    await ProfileModel.updateOne({ userId: later.id }, { allergens: ['gluten'] });
    const now = mondayLunch((await later.call('get', '/plans/current')).body);
    expect(now.sides[0]).toBe('poli'); // the saved plan does not change by itself
    expect(now.allergyAlert).toEqual(['gluten']);
    expect((await later.call('get', `/recipes/${now.recipeId}?sides=${now.sides.join(',')}`)).body.allergyAlert).toEqual(['gluten']);
  }, 60_000);

  it('a swap and undo keep the sides right', async () => {
    const { call, plan, meal } = await userWith('Pithla');
    const swapped = await call('post', `/plans/${plan.id}/swap`, { date: MONDAY, slot: 'lunch' });
    expect(swapped.status).toBe(200);
    const next = mondayLunch(swapped.body);
    expect(next.recipeId).not.toBe(meal.recipeId);
    expect(Boolean(next.sides)).toBe(next.name.includes(' with ') && Boolean((await RecipeModel.findById(next.recipeId))!.mainSide));
    const undone = await call('post', `/plans/${plan.id}/undo`, { undoId: swapped.body.undoId });
    expect(undone.status).toBe(200);
    expect(mondayLunch(undone.body)).toMatchObject({ recipeId: meal.recipeId, name: meal.name, sides: meal.sides });
  });

  it('a plan saved before this change still loads, swaps and can be approved', async () => {
    const { call, plan, recipe } = await userWith('Pithla');
    const doc = (await MealPlanModel.findById(plan.id))!;
    for (const m of doc.days.flatMap((d) => d.meals)) m.sides = undefined;
    doc.markModified('days');
    await doc.save();
    const current = (await call('get', '/plans/current')).body;
    expect(mondayLunch(current).sides).toBeUndefined();
    expect(mondayLunch(current).recipeId).toBe(recipe.id);
    expect((await call('post', `/plans/${plan.id}/swap`, { date: MONDAY, slot: 'dinner' })).status).toBe(200);
    expect((await call('post', `/plans/${plan.id}/approve`)).status).toBe(200);
  });

  it('an optional peanut counts for the allergy, and is shown as optional', async () => {
    const user = await userWith('Tomato Bhaji');
    const chitranna = await recipeNamed('Chitranna');
    expect(chitranna.computed.allergens).toContain('peanut');
    const { body } = await user.call('get', `/recipes/${chitranna.id}`);
    expect(body.optionalItems).toEqual(['Peanuts', 'Cashews']);
    expect(body.ingredients.map((i: Json) => i.name).join()).not.toMatch(/peanut|cashew/i);
    expect(body.allergens).toContain('peanut');
    const konir = (await user.call('get', `/recipes/${(await recipeNamed('Aloo Konir Dom')).id}`)).body;
    expect(konir.plainOil).toBe(true);
    expect(konir.ingredients.map((i: Json) => i.name)).toContain('Plain oil (Sunflower Oil)');
  });
});
