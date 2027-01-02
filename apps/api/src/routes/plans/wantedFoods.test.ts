import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import pino from 'pino';
import request from 'supertest';
import { createApp } from '../../app.js';
import { FoodModel } from '../../models/Food.js';
import { MealHistoryModel } from '../../models/MealHistory.js';
import { MealPlanModel } from '../../models/MealPlan.js';
import { ProfileModel } from '../../models/Profile.js';
import { RecipeModel } from '../../models/Recipe.js';
import { UserModel } from '../../models/User.js';
import { readDataFile } from '../../scripts/checkRecipes.js';
import { importSampleData } from '../../seed.js';
import { updateProfile } from '../../services/profile/profileStore.js';
import { startMongoMemory, stopMongoMemory } from '../../test/mongoMemory.js';
import { signAccessToken } from '../auth/jwtUtils.js';

// "Foods I want" and drinks through the API, on the sample data. Made-up users only.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const JWT_SECRET = 'test-jwt-secret-32-characters-long!!';
const MONDAY = '2026-06-15';
const HABITS = { dietType: 'veg', allergens: [], dislikes: [], foodStyle: 'home', region: 'pan_indian' };
let app: ReturnType<typeof createApp>;
let phone = 0;

beforeAll(async () => {
  await startMongoMemory();
  await importSampleData(
    {
      foods: await readDataFile('foods'), portionMeasures: await readDataFile('portionMeasures'), groceryItems: await readDataFile('groceryItems'),
      recipes: [...(await readDataFile<unknown[]>('recipes')), ...(await readDataFile<unknown[]>('realRecipes'))],
    },
    { approveRecipes: true },
  );
  await Promise.all([MealPlanModel.init(), MealHistoryModel.init()]);
  app = createApp({
    webOrigin: 'http://localhost:5173', logger: pino({ level: 'silent' }), isProduction: false, jwtSecret: JWT_SECRET, jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!',
    otpSecret: 'test-otp-secret-16c', healthEncryptionKey: 'a'.repeat(64), now: () => new Date(`${MONDAY}T02:00:00Z`),
  });
}, 300_000);
afterAll(stopMongoMemory);
afterEach(async () => {
  await RecipeModel.updateMany({ status: 'draft' }, { status: 'approved' });
  await Promise.all([UserModel, ProfileModel, MealPlanModel, MealHistoryModel].map((m) => (m as typeof UserModel).deleteMany({})));
});

const foodId = async (name: string): Promise<string> => (await FoodModel.findOne({ name }).orFail())._id.toString();
const recipeId = async (start: string): Promise<string> => (await RecipeModel.findOne({ name: new RegExp(`^${start}`) }).orFail())._id.toString();
const gatedIds = async (food: string): Promise<string[]> => (await RecipeModel.find({ onlyIfPicked: food }).lean()).map((r) => r._id.toString());
const idsIn = (plan: Json): string[] => plan.days.flatMap((d: Json) => d.meals.map((m: Json) => m.recipeId));

async function newUser(extra: Record<string, unknown> = {}) {
  const user = await UserModel.create({ phone: `+91553${String(++phone).padStart(7, '0')}`, role: 'user', tokenVersion: 0 });
  const answers = {
    mainGoal: 'eat_healthy', addOns: [], age: 30, sex: 'female', heightCm: 160, weightKg: 60, activityLevel: 'light', workoutDaysPerWeek: 2, ...HABITS,
    weeklyBudgetInr: 3000, householdSize: 1, treatMealsPerWeek: 0, healthEligible: true, dataProcessingConsent: true, aboutYouComplete: true,
    targets: { calcVersion: '1.0.0', calories: 1800, protein: 70, fat: 50, carbs: 268, bmr: 1300, tdee: 1800 }, ...extra,
  };
  await updateProfile(user._id.toString(), (profile) => void Object.assign(profile, answers), { create: true });
  const token = signAccessToken(user._id.toString(), 'user', JWT_SECRET);
  const send = (method: 'get' | 'post' | 'put', url: string, body?: object) => request(app)[method](`/api/v1${url}`).set('Authorization', `Bearer ${token}`).send(body);
  const ok = async (method: 'get' | 'post' | 'put', url: string, body?: object): Promise<Json> => {
    const response = await send(method, url, body);
    expect(response.status, `${url} ${JSON.stringify(response.body)}`).toBeLessThan(300);
    return response.body;
  };
  return { id: user._id, send, ok };
}

describe('choosing foods', () => {
  const look = (user: Awaited<ReturnType<typeof newUser>>, search: string, answers: object = {}) => user.ok('post', '/foods/wanted', { dietType: 'veg', allergens: [], avoidFoodIds: [], search, ...answers });

  it('says why a food cannot be picked', async () => {
    const user = await newUser();
    const [oats, chicken] = [await foodId('Oats'), await foodId('Chicken Breast').catch(async () => (await FoodModel.findOne({ name: /Chicken/ }).orFail())._id.toString())];
    const blockedOf = (body: Json, id: string) => body.foods.find((f: Json) => f.id === id)?.blocked;
    expect(blockedOf(await look(user, 'oats'), oats)).toBeNull();
    expect(blockedOf(await look(user, 'oats', { allergens: ['gluten'] }), oats)).toBe('allergen');
    expect(blockedOf(await look(user, 'oats', { avoidFoodIds: [oats] }), oats)).toBe('avoided');
    expect(blockedOf(await look(user, 'chicken'), chicken)).toBe('diet');
    // No dish has walnuts. Juice dishes are only by hand, so juice cannot be picked either.
    expect(blockedOf(await look(user, 'walnut'), await foodId('Walnuts'))).toBe('no_dish');
    expect(blockedOf(await look(user, 'juice'), await foodId('Orange Juice'))).toBe('no_dish');
  });

  it('a food is greyed out until one of its dishes is approved', async () => {
    const user = await newUser();
    const avocado = await foodId('Avocado');
    expect((await look(user, 'avocado')).foods).toEqual([{ id: avocado, name: expect.stringContaining('Avocado'), blocked: null }]);
    await RecipeModel.updateMany({ onlyIfPicked: 'Avocado' }, { status: 'draft' });
    expect((await look(user, 'avocado')).foods[0].blocked).toBe('no_dish');
  });

  it('the server refuses what the app greys out, more than 5, and the same food twice', async () => {
    const user = await newUser();
    const oats = await foodId('Oats');
    const save = (body: object) => user.send('put', '/profile/food-habits', { ...HABITS, ...body });
    const refused = async (body: object, text: RegExp) => {
      const response = await save(body);
      expect([response.status, response.body.error.code]).toEqual([400, 'FOOD_NOT_POSSIBLE']);
      expect(response.body.error.message).toMatch(text);
    };
    await refused({ wantFoodIds: [oats], allergens: ['gluten'] }, /not safe for your allergies/);
    await refused({ wantFoodIds: [oats], avoidFoodIds: [oats] }, /foods to avoid/);
    await refused({ wantFoodIds: [await foodId('Paneer')], dietType: 'vegan' }, /does not fit your diet/);
    expect((await save({ wantFoodIds: [oats, oats] })).status).toBe(400);
    expect((await save({ wantFoodIds: Array.from({ length: 6 }, () => new Types.ObjectId().toString()) })).status).toBe(400);
    expect((await save({ wantFoodIds: [new Types.ObjectId().toString()] })).body.error.code).toBe('UNKNOWN_FOOD');
    expect((await user.ok('get', '/profile')).wantFoodIds).toEqual([]);
  });

  it('is saved encrypted, and a save without the list keeps it', async () => {
    const user = await newUser();
    const oats = await foodId('Oats');
    expect((await user.ok('put', '/profile/food-habits', { ...HABITS, wantFoodIds: [oats] })).wantFoodIds).toEqual([oats]);
    const row = (await ProfileModel.collection.findOne({ userId: user.id }))!;
    expect(row.sealed.wantFoodIds).toMatch(/^v1:/);
    expect(JSON.stringify(row)).not.toContain(oats);
    await user.ok('put', '/profile/food-habits', HABITS);
    expect((await user.ok('get', '/profile')).wantFoodIds).toEqual([oats]);
  });
});

describe('a new plan', () => {
  it('has the picked food 2 to 4 times, and special dishes only for who picked them', async () => {
    const quinoa = await foodId('Quinoa');
    const gated = await gatedIds('Quinoa');
    expect(gated.length).toBeGreaterThan(0);
    const plan = await (await newUser({ wantFoodIds: [quinoa] })).ok('post', '/plans');
    const count = idsIn(plan).filter((id) => gated.includes(id)).length;
    // One quinoa dish can come twice a week at most.
    expect(count).toBe(2);
    expect(plan.wantedNotes).toBeUndefined();

    const special = (await RecipeModel.find({ onlyIfPicked: { $exists: true } }).lean()).map((r) => r._id.toString());
    const without = await (await newUser()).ok('post', '/plans');
    expect(idsIn(without).filter((id) => special.includes(id))).toEqual([]);
    expect(without.wantedNotes).toBeUndefined();
  }, 60_000);

  it('an allergy that came later wins: the plan says so, and the line is encrypted in the database', async () => {
    const user = await newUser({ wantFoodIds: [await foodId('Oats')], allergens: ['gluten'] });
    const plan = await user.ok('post', '/plans');
    expect(plan.wantedNotes).toEqual([expect.stringMatching(/Oats.* did not fit this week: it does not fit your diet, allergies or foods to avoid\.$/)]);
    expect((await user.ok('get', '/plans/current')).wantedNotes).toEqual(plan.wantedNotes);
    const row = (await MealPlanModel.collection.findOne({ userId: user.id }))!;
    expect(row.wantedNotes).toMatch(/^v1:/);
    expect(JSON.stringify(row)).not.toMatch(/did not fit|allergies/);
  }, 60_000);

  it('never has juice', async () => {
    const juices = (await RecipeModel.find({ name: /juice/i }).lean()).map((r) => r._id.toString());
    expect(juices).toHaveLength(2);
    const plan = await (await newUser({ likedRecipeIds: juices })).ok('post', '/plans');
    expect(idsIn(plan).filter((id) => juices.includes(id))).toEqual([]);
  }, 60_000);
});

describe('juice in a plan', () => {
  it('breakfast or snack, one glass a day, counted in calories, and the whole fruit is suggested', async () => {
    const user = await newUser();
    const plan = await user.ok('post', '/plans');
    const [orange, apple, fruit] = [await recipeId('Santra Juice'), await recipeId('Seb Juice'), await recipeId('Santra \\(Orange\\)')];
    const date = plan.days[1].date;
    const list = (slot: string, id: string) => user.ok('get', `/plans/${plan.id}/dishes?date=${date}&slot=${slot}&change=add&recipeId=${id}`);

    expect((await list('lunch', orange)).dishes[0].blocked).toEqual({ reason: 'drink_slot' });
    const refused = await user.send('post', `/plans/${plan.id}/dishes`, { date, slot: 'dinner', recipeId: orange });
    expect([refused.status, refused.body.error.message]).toEqual([409, 'Drinks go with breakfast or a snack only.']);

    // A day where the planner did not add the orange itself, so the fruit can still be suggested.
    const free = plan.days.find((d: Json) => d.meals.every((m: Json) => m.recipeId !== fruit)).date;
    const shown = (await user.ok('get', `/plans/${plan.id}/dishes?date=${free}&slot=breakfast&change=add&recipeId=${orange}`)).dishes[0];
    expect(shown.blocked ?? null).toBeNull();
    expect(shown.wholeFruit).toEqual({ recipeId: fruit, name: 'Santra (Orange)' });

    const before = plan.days.find((d: Json) => d.date === free).totals.kcal;
    const added = await user.ok('post', `/plans/${plan.id}/dishes`, { date: free, slot: 'breakfast', recipeId: orange });
    const day = (added.plan ?? added).days.find((d: Json) => d.date === free);
    expect(day.totals.kcal - before).toBeCloseTo(248 * 0.45, -1);

    const second = await user.send('post', `/plans/${plan.id}/dishes`, { date: free, slot: 'snack', recipeId: apple });
    expect([second.status, second.body.error.message]).toEqual([409, 'At most one glass of fruit juice a day.']);
  }, 60_000);
});
