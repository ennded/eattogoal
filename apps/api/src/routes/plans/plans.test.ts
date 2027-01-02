import { readFile } from 'node:fs/promises';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { Types } from 'mongoose';
import { sideFits, type ProteinSide } from '@eat2goal/shared';
import { createApp } from '../../app.js';
import { FoodModel } from '../../models/Food.js';
import { GroceryItemModel } from '../../models/GroceryItem.js';
import { MealHistoryModel } from '../../models/MealHistory.js';
import { MealPlanModel } from '../../models/MealPlan.js';
import { PantryModel } from '../../models/Pantry.js';
import { ProfileModel } from '../../models/Profile.js';
import { RecipeModel } from '../../models/Recipe.js';
import { RecipeFeedbackModel } from '../../models/RecipeFeedback.js';
import { UserModel } from '../../models/User.js';
import { importSampleData } from '../../seed.js';
import { MockGoalParser } from '../../services/goal/GoalParser.js';
import { MockGoogleVerifier } from '../../services/google/GoogleVerifier.js';
import { loadEligibleProfile, loadPlannerContext } from '../../services/planner/plannerContext.js';
import { ConsoleSmsProvider } from '../../services/sms/SmsProvider.js';
import { startMongoMemory, stopMongoMemory } from '../../test/mongoMemory.js';
import { signAccessToken } from '../auth/jwtUtils.js';

const JWT_SECRET = 'test-jwt-secret-32-characters-long!!';
const MONDAY = '2026-06-15';
let clock = new Date(`${MONDAY}T06:00:00Z`);
let app: ReturnType<typeof createApp>;
let phone = 0;

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

// The sample recipes, foods and mock prices are loaded once. Tests only read them, or put them back.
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
  clock = new Date(`${MONDAY}T06:00:00Z`);
  app = createApp({
    webOrigin: 'http://localhost:5173',
    logger: pino({ level: 'silent' }),
    isProduction: false,
    jwtSecret: JWT_SECRET,
    jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!',
    otpSecret: 'test-otp-secret-16c',
    smsProvider: new ConsoleSmsProvider(),
    goalParser: new MockGoalParser(),
    googleVerifier: new MockGoogleVerifier(),
    healthEncryptionKey: 'a'.repeat(64),
    now: () => clock,
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all([UserModel, ProfileModel, PantryModel, MealPlanModel, MealHistoryModel, RecipeFeedbackModel].map((m) => (m as typeof UserModel).deleteMany({})));
});

const TARGETS = { calcVersion: '1.0.0', calories: 1800, protein: 70, fat: 50, carbs: 268, bmr: 1300, tdee: 1800 };

async function newUser(extra: Record<string, unknown> = {}) {
  const user = await UserModel.create({ phone: `+91770${String(++phone).padStart(7, '0')}`, role: 'user', tokenVersion: 0 });
  await ProfileModel.create({
    userId: user._id, mainGoal: 'eat_healthy', addOns: [], age: 30, sex: 'female', heightCm: 160, weightKg: 60,
    activityLevel: 'light', workoutDaysPerWeek: 2, dietType: 'veg', allergens: [], dislikes: [], foodStyle: 'home',
    region: 'pan_indian', weeklyBudgetInr: 3000, householdSize: 1, treatMealsPerWeek: 0, healthEligible: true,
    dataProcessingConsent: true, aboutYouComplete: true, targets: TARGETS, ...extra,
  });
  const token = signAccessToken(user._id.toString(), 'user', JWT_SECRET);
  const id = user._id.toString();
  const call = (method: 'get' | 'post' | 'put' | 'delete', path: string, body?: object) => {
    const r = request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`);
    return body ? r.send(body) : r;
  };
  return {
    id,
    call,
    async plan(body?: object): Promise<Json> {
      const response = await call('post', '/plans', body);
      expect(response.status, JSON.stringify(response.body)).toBe(201);
      return response.body;
    },
  };
}

/** A draft on the days of an approved plan, as older data may have it. */
async function copyAsDraft(planId: string): Promise<{ id: string }> {
  const { _id, approvedAt, grocery, builtWith, ...rest } = (await MealPlanModel.findById(planId).lean())!;
  void [_id, approvedAt, grocery, builtWith]; // the target numbers open only for their own plan
  return { id: (await MealPlanModel.create({ ...rest, status: 'draft' })).id as string };
}

const mealsOf = (plan: Json): Json[] => plan.days.flatMap((d: Json) => d.meals);
const recipeIdsOf = (plan: Json): string[] => mealsOf(plan).filter((m) => m.kind === 'recipe').map((m) => m.recipeId);
const mealAt = (plan: Json, day: number, slot: string): Json => plan.days[day].meals.find((m: Json) => m.slot === slot && m.kind !== 'side');
const foodId = async (name: string) => (await FoodModel.findOne({ name }))!._id.toString();
const expectError = (response: { status: number; body: Json }, status: number, code: string) =>
  expect([response.status, response.body.error?.code]).toEqual([status, code]);

describe('login and eligibility', () => {
  const id = new Types.ObjectId().toString();
  it.each([
    ['post', '/plans'], ['get', '/plans/current'], ['post', `/plans/${id}/swap`], ['post', `/plans/${id}/undo`],
    ['get', `/plans/${id}/dishes`], ['post', `/plans/${id}/dishes`], ['post', `/plans/${id}/dishes/remove`], ['post', `/plans/${id}/approve`],
    ['get', `/plans/${id}/grocery-list`], ['get', '/pantry'], ['put', '/pantry'],
    ['get', `/recipes/${id}`], ['post', `/recipes/${id}/feedback`], ['put', '/profile/pinned-meals'], ['put', '/profile/avoid-foods'],
  ] as const)('%s %s needs a login', async (method, path) => {
    expectError(await request(app)[method](`/api/v1${path}`), 401, 'UNAUTHORIZED');
  });

  it('a low weight pauses new weight-loss plans: nothing is built or approved, and the plan stays', async () => {
    const user = await newUser({ mainGoal: 'lose' });
    const draft = await user.plan();
    await ProfileModel.updateOne({ userId: user.id }, { weightKg: 45 }); // BMI 17.6
    expectError(await user.call('post', '/plans'), 409, 'WEIGHT_LOSS_PAUSED');
    expectError(await user.call('post', `/plans/${draft.id}/approve`), 409, 'WEIGHT_LOSS_PAUSED');
    expect((await user.call('get', '/plans/current')).body).toMatchObject({ id: draft.id, status: 'draft' });
    // With another goal it goes on.
    await user.call('put', '/profile/goals', { mainGoal: 'eat_healthy', addOns: [] });
    expect((await user.call('post', '/plans')).status).toBe(201);
  });

  it('"Yes" in the health check hides an approved plan and its grocery list, and deletes nothing', async () => {
    const user = await newUser();
    const plan = await user.plan();
    expect((await user.call('post', `/plans/${plan.id}/approve`)).status).toBe(200);
    expect((await user.call('post', '/profile/health-check', { anyApply: true })).body).toEqual({ eligible: false, doctorMessage: true });
    expectError(await user.call('get', '/plans/current'), 403, 'NOT_ELIGIBLE');
    expectError(await user.call('get', `/plans/${plan.id}/grocery-list`), 403, 'NOT_ELIGIBLE');
    expect(await MealPlanModel.countDocuments({ userId: user.id, status: 'approved' })).toBe(1);
  });

  it('an out-of-scope user gets the doctor message, also for an older plan', async () => {
    const user = await newUser();
    const plan = await user.plan();
    await ProfileModel.updateOne({ userId: user.id }, { healthEligible: false });
    const tries = [
      user.call('post', '/plans'), user.call('get', '/plans/current'), user.call('post', `/plans/${plan.id}/approve`),
      user.call('post', `/plans/${plan.id}/swap`, { date: MONDAY, slot: 'lunch' }), user.call('get', `/plans/${plan.id}/grocery-list`),
      user.call('get', `/recipes/${recipeIdsOf(plan)[0]}`),
    ];
    for (const response of await Promise.all(tries)) {
      expectError(response, 403, 'NOT_ELIGIBLE');
      expect(response.body.error.message).toMatch(/doctor/);
    }
  });

  it('needs the health check, About you and targets', async () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ healthEligible: undefined }, 'HEALTH_CHECK_REQUIRED'],
      [{ aboutYouComplete: false }, 'ABOUT_YOU_INCOMPLETE'],
      [{ targets: undefined }, 'TARGETS_NOT_COMPUTED'],
    ];
    for (const [extra, code] of cases) expectError(await (await newUser(extra)).call('post', '/plans'), 400, code);
    expect(await MealPlanModel.countDocuments()).toBe(0);
  });
});

describe('POST /plans', () => {
  it('builds a draft of 7 days, with numbers from the database', async () => {
    const user = await newUser();
    const plan = await user.plan();
    expect(plan).toMatchObject({ weekStart: MONDAY, status: 'draft', approvedAt: null });
    expect(plan.days.map((d: Json) => d.date)).toEqual(['15', '16', '17', '18', '19', '20', '21'].map((d) => `2026-06-${d}`));

    const recipes = new Map((await RecipeModel.find().lean()).map((r) => [r._id.toString(), r]));
    expect(recipeIdsOf(plan).length).toBeGreaterThan(20);
    for (const meal of mealsOf(plan).filter((m) => m.kind === 'recipe')) {
      const { computed } = recipes.get(meal.recipeId)!;
      expect(Math.abs(meal.kcal - computed.nutrition.kcal * meal.portion)).toBeLessThan(1);
      expect(Math.abs(meal.costInr - computed.costPerServing * meal.portion)).toBeLessThan(0.1);
      expect(meal.homeMeasure).toMatch(/^[\d¼⅓½⅔¾]+ (bowl (papaya|watermelon) \(\d+ g to eat\)|[a-z]+( \(.+\))?)$/); // "1½ katori", "1 plate (3 rotis)" or "1 bowl papaya (145 g to eat)", never "1½ 1 katori"
    }
    for (const day of plan.days) expect(day.totals.kcal).toBe(day.meals.reduce((s: number, m: Json) => s + (m.isTreat ? 0 : m.kcal), 0));
  });

  it('does not show the seed or the scoring notes', async () => {
    const text = JSON.stringify(await (await newUser()).plan());
    for (const word of ['"seed"', '"reasons"', '"failedRules"', '"swappedAway"', '"grocery"', '"userId"', 'score']) expect(text).not.toContain(word);
  });

  it('uses the date in India', async () => {
    clock = new Date('2026-06-15T19:00:00Z'); // 00:30 on 16 June in India
    expect((await (await newUser()).plan()).weekStart).toBe('2026-06-16');
  });

  it('starts today or up to 7 days ahead', async () => {
    const user = await newUser();
    expect((await user.plan({ weekStart: '2026-06-22' })).weekStart).toBe('2026-06-22');
    for (const weekStart of ['2026-06-14', '2026-06-23']) expectError(await user.call('post', '/plans', { weekStart }), 400, 'INVALID_WEEK_START');
    expectError(await user.call('post', '/plans', { weekStart: '2026-02-30' }), 400, 'INVALID_BODY');
  });

  it('rejects numbers from the client', async () => {
    const user = await newUser();
    expectError(await user.call('post', '/plans', { calories: 900 }), 400, 'INVALID_BODY');
    const plan = await user.plan();
    expectError(await user.call('post', `/plans/${plan.id}/swap`, { date: MONDAY, slot: 'lunch', recipeId: plan.id, kcal: 900 }), 400, 'INVALID_BODY');
    expectError(await user.call('post', `/plans/${plan.id}/approve`, { kcal: 1 }), 400, 'INVALID_BODY');
  });

  it('uses approved recipes only', async () => {
    const hidden = (await RecipeModel.find().sort({ _id: 1 }).limit(20)).map((r) => r._id);
    await RecipeModel.updateMany({ _id: { $in: hidden.slice(0, 10) } }, { status: 'draft' });
    await RecipeModel.updateMany({ _id: { $in: hidden.slice(10) } }, { status: 'retired' });
    try {
      const used = recipeIdsOf(await (await newUser()).plan());
      expect(used.length).toBeGreaterThan(0);
      expect(used.filter((id) => hidden.some((h) => h.toString() === id))).toEqual([]);

      await RecipeModel.updateMany({}, { status: 'draft' });
      expectError(await (await newUser()).call('post', '/plans'), 409, 'NO_RECIPES');
    } finally {
      await RecipeModel.updateMany({}, { status: 'approved' });
    }
  });

  it('follows pins, "I avoid", typed dislikes and "never"', async () => {
    const [paneer, potato] = await Promise.all([foodId('Paneer'), foodId('Potato')]);
    const lunch = (await RecipeModel.findOne({ hidden: { $ne: true }, mealTypes: 'lunch', 'computed.dietType': { $in: ['veg', 'vegan'] }, 'ingredients.foodId': { $nin: [paneer, potato] } }))!;
    const never = (await RecipeModel.findOne({ hidden: { $ne: true }, mealTypes: 'dinner', _id: { $ne: lunch._id }, 'computed.dietType': { $in: ['veg', 'vegan'] } }))!;
    const user = await newUser({ dislikes: ['  pOTATO ', 'boring food'] });
    expect((await user.call('put', '/profile/avoid-foods', { avoidFoodIds: [paneer] })).status).toBe(200);
    expect((await user.call('put', '/profile/pinned-meals', { pinnedMeals: [{ recipeId: lunch.id, weekday: 2, slot: 'lunch' }] })).status).toBe(200);
    expect((await user.call('post', `/recipes/${never.id}/feedback`, { rating: 'never' })).status).toBe(201);

    const plan = await user.plan();
    expect(mealAt(plan, 2, 'lunch')).toMatchObject({ recipeId: lunch.id, isPinned: true });
    expect(recipeIdsOf(plan)).not.toContain(never.id);
    const used = await RecipeModel.find({ _id: { $in: recipeIdsOf(plan) } });
    const foods = used.flatMap((r) => r.ingredients.map((i) => i.foodId.toString()));
    expect(foods).not.toContain(paneer);
    expect(foods).not.toContain(potato);
  });
});

describe('protein sides follow the diet and allergy rules', () => {
  // A high protein target, so the planner wants to add sides
  const hungry = { targets: { ...TARGETS, protein: 125 }, mainGoal: 'build_muscle' };
  const sideNames = async (extra: Record<string, unknown>) => {
    const user = await newUser({ ...hungry, ...extra });
    const names = new Set<string>();
    for (let i = 0; i < 3; i++) for (const m of mealsOf(await user.plan())) if (m.kind === 'side') names.add(m.name);
    return [...names].sort();
  };

  it('veg and Jain: curd and milk, never eggs', async () => {
    for (const dietType of ['veg', 'jain']) {
      const names = await sideNames({ dietType });
      expect(names.length, dietType).toBeGreaterThan(0);
      expect(names, dietType).not.toContain('Anda (Egg)');
    }
  }, 30_000);
  it('egg and non-veg: eggs are allowed', async () => {
    for (const dietType of ['egg', 'nonveg']) expect(await sideNames({ dietType }), dietType).toContain('Anda (Egg)');
  }, 30_000);
  it('vegan: no side at all', async () => {
    expect(await sideNames({ dietType: 'vegan' })).toEqual([]);
  });
  it('milk allergy: no curd and no milk', async () => {
    // 125 g of protein is out of reach without milk, and then there is no plan at all
    expect(await sideNames({ dietType: 'veg', allergens: ['milk'], targets: { ...TARGETS, protein: 90 } })).toEqual([]);
    expect(await sideNames({ dietType: 'egg', allergens: ['milk'] })).toEqual(['Anda (Egg)']);
  }, 30_000);
  it('egg allergy: no eggs', async () => {
    const names = await sideNames({ dietType: 'nonveg', allergens: ['egg'] });
    expect(names.length).toBeGreaterThan(0);
    expect(names).not.toContain('Anda (Egg)');
  });

  const loadSides = async (userId: string) => {
    const context = await loadPlannerContext(await loadEligibleProfile(userId), clock, new Date(`${MONDAY}T00:00:00Z`));
    return { sides: context.sides!, profile: context.profile };
  };
  const byName = (sides: ProteinSide[], name: string) => sides.find((s) => s.name === name)!;

  it('computes the side numbers from the Food table', async () => {
    const { sides } = await loadSides((await newUser()).id);
    const curd = (await FoodModel.findOne({ name: 'Curd' }))!;
    expect(byName(sides, 'Dahi (Curd)').nutrition.protein).toBeCloseTo(curd.per100g.protein * 1.5, 1); // 1 katori = 150 g
    expect(byName(sides, 'Dahi (Curd)').costPerServing).toBeGreaterThan(0);
    expect(sides.map((s) => s.homeMeasure)).toEqual(['1 katori curd', '1 cup milk', '2 eggs']);
  });

  it('eggs and dairy stay out even if the Food row is wrong', async () => {
    const before = await FoodModel.find({ name: { $in: ['Egg', 'Curd'] } }).lean();
    await FoodModel.updateMany({ name: { $in: ['Egg', 'Curd'] } }, { dietType: 'vegan', jainSafe: true, allergens: [] });
    try {
      for (const dietType of ['vegan', 'veg', 'jain']) {
        const { sides, profile } = await loadSides((await newUser({ dietType })).id);
        expect(sideFits(byName(sides, 'Anda (Egg)'), profile), dietType).toBe(false);
      }
      const { sides, profile } = await loadSides((await newUser({ allergens: ['milk'] })).id);
      expect(sideFits(byName(sides, 'Dahi (Curd)'), profile)).toBe(false);
    } finally {
      for (const { _id, dietType, jainSafe, allergens } of before) await FoodModel.updateOne({ _id }, { dietType, jainSafe, allergens });
    }
  });
});

describe('GET /plans/current', () => {
  it('gives the newest plan that covers today, else the next one', async () => {
    const user = await newUser();
    expectError(await user.call('get', '/plans/current'), 404, 'NO_PLAN');
    const next = await user.plan({ weekStart: '2026-06-22' });
    expect((await user.call('get', '/plans/current')).body).toEqual(next);
    await user.plan();
    const newest = await user.plan();
    expect((await user.call('get', '/plans/current')).body).toEqual(newest);
    clock = new Date('2026-06-22T06:00:00Z');
    expect((await user.call('get', '/plans/current')).body.id).toBe(next.id);
    clock = new Date('2026-07-10T06:00:00Z');
    expectError(await user.call('get', '/plans/current'), 404, 'NO_PLAN');
  });

  it('prefers the approved plan over a newer draft of the same days', async () => {
    const user = await newUser();
    const first = await user.plan();
    await user.call('post', `/plans/${first.id}/approve`);
    // The API keeps one draft for the same days, so an older one like this can only come from old data.
    await copyAsDraft(first.id);
    expect((await user.call('get', '/plans/current')).body).toMatchObject({ id: first.id, status: 'approved' });
  });
});

describe("another user's plan", () => {
  it('looks like no plan at all', async () => {
    const [owner, other] = [await newUser(), await newUser()];
    const plan = await owner.plan();
    expectError(await other.call('get', '/plans/current'), 404, 'NO_PLAN');
    expectError(await other.call('post', `/plans/${plan.id}/swap`, { date: MONDAY, slot: 'lunch' }), 404, 'NOT_FOUND');
    expectError(await other.call('post', `/plans/${plan.id}/approve`), 404, 'NOT_FOUND');
    expect((await owner.call('get', '/plans/current')).body).toEqual(plan);
    expect(await MealHistoryModel.countDocuments()).toBe(0);
  });
  it('a bad id gives 400', async () => {
    expectError(await (await newUser()).call('post', '/plans/nope/approve'), 400, 'INVALID_ID');
  });
});

describe('POST /plans/:id/swap', () => {
  it('replaces one meal, saves it, and remembers the old recipe', async () => {
    const user = await newUser();
    const plan = await user.plan();
    const old = mealAt(plan, 1, 'dinner').recipeId;
    const response = await user.call('post', `/plans/${plan.id}/swap`, { date: '2026-06-16', slot: 'dinner' });
    expect(response.status).toBe(200);
    expect(mealAt(response.body, 1, 'dinner').recipeId).not.toBe(old);
    for (const slot of ['breakfast', 'lunch', 'snack']) expect(mealAt(response.body, 1, slot)).toEqual(mealAt(plan, 1, slot));
    expect(response.body.days.filter((_: Json, i: number) => i !== 1)).toEqual(plan.days.filter((_: Json, i: number) => i !== 1));
    const { undoId, groceryPreview, ...changed } = response.body;
    expect(undoId).toBeTruthy();
    expect(groceryPreview).toEqual((await user.call('get', `/plans/${plan.id}/grocery-preview`)).body);
    expect((await user.call('get', '/plans/current')).body).toEqual(changed);

    const saved = (await MealPlanModel.findById(plan.id))!;
    expect(saved.swappedAway.map((s) => s.recipeId.toString())).toEqual([old]);
    const again = await user.call('post', `/plans/${plan.id}/swap`, { date: '2026-06-16', slot: 'dinner' });
    expect(mealAt(again.body, 1, 'dinner').recipeId).not.toBe(old);
  });

  it('two swaps at the same moment never overwrite each other', async () => {
    const user = await newUser();
    const plan = await user.plan();
    const responses = await Promise.all(
      ['breakfast', 'lunch', 'dinner'].map((slot) => user.call('post', `/plans/${plan.id}/swap`, { date: MONDAY, slot })),
    );
    const done = responses.filter((r) => r.status === 200).length;
    expect(done).toBeGreaterThan(0);
    for (const r of responses.filter((x) => x.status !== 200)) expectError(r, 409, 'PLAN_CHANGED');
    expect((await MealPlanModel.findById(plan.id))!.swappedAway).toHaveLength(done);
  });

  it('a save on an old copy fails', async () => {
    const plan = await (await newUser()).plan();
    const [a, b] = [(await MealPlanModel.findById(plan.id))!, (await MealPlanModel.findById(plan.id))!];
    a.warnings = ['first'];
    b.warnings = ['second'];
    await a.save();
    await expect(b.save()).rejects.toThrow(/version/i);
  });

  it('gives clear errors', async () => {
    const user = await newUser({ treatMealsPerWeek: 1 });
    const plan = await user.plan();
    const swap = (body: object) => user.call('post', `/plans/${plan.id}/swap`, body);
    const treatDay = plan.days.find((d: Json) => d.meals.some((m: Json) => m.isTreat));
    expectError(await swap({ date: treatDay.date, slot: treatDay.meals.find((m: Json) => m.isTreat).slot }), 400, 'TREAT_MEAL');
    expectError(await swap({ date: '2026-07-01', slot: 'lunch' }), 404, 'MEAL_NOT_FOUND');

    const recipeMeal = plan.days[0].meals.find((m: Json) => m.kind === 'recipe');
    const same = await RecipeModel.find({ mealTypes: recipeMeal.slot });
    await MealPlanModel.updateOne({ _id: plan.id }, { swappedAway: same.map((r) => ({ date: MONDAY, slot: recipeMeal.slot, recipeId: r._id })) });
    const before = (await user.call('get', '/plans/current')).body;
    expectError(await swap({ date: MONDAY, slot: recipeMeal.slot }), 409, 'NO_ALTERNATIVE');
    expect((await user.call('get', '/plans/current')).body).toEqual(before);

    clock = new Date('2026-06-22T06:00:00Z');
    expectError(await swap({ date: MONDAY, slot: recipeMeal.slot }), 409, 'PLAN_EXPIRED');
  });

  it('is blocked when another meal no longer fits, but the meal itself may be the problem', async () => {
    const user = await newUser();
    const plan = await user.plan();
    const ids = recipeIdsOf(plan);
    const single = plan.days.flatMap((d: Json) => d.meals.map((m: Json) => ({ ...m, date: d.date })))
      .find((m: Json) => m.kind === 'recipe' && ids.filter((id) => id === m.recipeId).length === 1);
    await user.call('post', `/recipes/${single.recipeId}/feedback`, { rating: 'never' });
    const other = plan.days.find((d: Json) => d.date !== single.date);
    expectError(await user.call('post', `/plans/${plan.id}/swap`, { date: other.date, slot: 'lunch' }), 409, 'PLAN_OUTDATED');
    expect((await user.call('post', `/plans/${plan.id}/swap`, { date: single.date, slot: single.slot })).status).toBe(200);
  });
});

describe('POST /plans/:id/approve', () => {
  it('approves once, and writes one history row for each recipe meal', async () => {
    const user = await newUser({ treatMealsPerWeek: 2 });
    const plan = await user.plan();
    const first = await user.call('post', `/plans/${plan.id}/approve`);
    expect(first.body).toMatchObject({ status: 'approved', approvedAt: clock.toISOString() });
    const count = recipeIdsOf(plan).length;
    expect(await MealHistoryModel.countDocuments({ userId: user.id, planId: plan.id })).toBe(count);

    clock = new Date('2026-06-15T08:00:00Z');
    expect((await user.call('post', `/plans/${plan.id}/approve`)).body).toEqual(first.body);
    expect(await MealHistoryModel.countDocuments()).toBe(count);
  });

  it('a second call completes the history if the first one failed', async () => {
    const user = await newUser();
    const plan = await user.plan();
    vi.spyOn(MealHistoryModel, 'bulkWrite').mockRejectedValueOnce(new Error('database down'));
    expect((await user.call('post', `/plans/${plan.id}/approve`)).status).toBe(500);
    expect(await MealHistoryModel.countDocuments()).toBe(0);
    expect((await user.call('post', `/plans/${plan.id}/approve`)).status).toBe(200);
    expect(await MealHistoryModel.countDocuments()).toBe(recipeIdsOf(plan).length);
  });

  it('locks today and the week: no swap today, no new plan and no second approval for the same days', async () => {
    const user = await newUser();
    const plan = await user.plan();
    await user.call('post', `/plans/${plan.id}/approve`);
    const draft = await copyAsDraft(plan.id);
    expectError(await user.call('post', `/plans/${plan.id}/swap`, { date: MONDAY, slot: 'lunch' }), 409, 'DAY_LOCKED');
    expectError(await user.call('post', '/plans'), 409, 'PLAN_ALREADY_APPROVED');
    expectError(await user.call('post', `/plans/${draft.id}/approve`), 409, 'PLAN_ALREADY_APPROVED');
    expect((await user.plan({ weekStart: '2026-06-22' })).status).toBe('draft');
  });

  it.each([
    ['a new allergy', { allergens: ['gluten', 'milk', 'peanut'] }],
    ['a stricter diet', { dietType: 'vegan' }],
  ])('refuses a plan that no longer fits: %s', async (_name, change) => {
    const user = await newUser();
    const plan = await user.plan();
    await ProfileModel.updateOne({ userId: user.id }, change);
    expectError(await user.call('post', `/plans/${plan.id}/approve`), 409, 'PLAN_OUTDATED');
    expect(await MealHistoryModel.countDocuments()).toBe(0);
  });

  it('refuses a recipe that was retired after the plan was built', async () => {
    const user = await newUser();
    const plan = await user.plan();
    const id = recipeIdsOf(plan)[0];
    await RecipeModel.updateOne({ _id: id }, { status: 'retired' });
    try {
      expectError(await user.call('post', `/plans/${plan.id}/approve`), 409, 'PLAN_OUTDATED');
    } finally {
      await RecipeModel.updateOne({ _id: id }, { status: 'approved' });
    }
  });
});

describe('allergens hidden in masala', () => {
  it('plans and swaps never use a dish that has, or may have, the allergen', async () => {
    const user = await newUser({ allergens: ['sesame'] });
    const bad = new Set((await RecipeModel.find({ 'seasonings.id': { $in: ['sesame_seeds', 'goda_masala'] } })).map((r) => r.id as string));
    expect(bad.size).toBeGreaterThan(5);
    let plan = await user.plan();
    const check = () => expect(recipeIdsOf(plan).filter((id) => bad.has(id))).toEqual([]);
    check();
    for (const slot of ['breakfast', 'lunch', 'snack', 'dinner']) {
      const response = await user.call('post', `/plans/${plan.id}/swap`, { date: MONDAY, slot });
      expect(response.status).toBe(200);
      plan = response.body;
      check();
    }
  }, 30_000);

  it('a recipe saved before this rule counts as having all of them, and curd with dal is not Jain-safe', async () => {
    const user = await newUser();
    const recipe = (await RecipeModel.findOne({ name: /^Soya Kadhi/ }).lean())!;
    await RecipeModel.collection.updateOne({ _id: recipe._id }, { $unset: { seasonings: '' }, $set: { 'computed.allergens': [], 'computed.jainSafe': true } });
    try {
      const { recipes } = await loadPlannerContext(await loadEligibleProfile(user.id), clock, new Date(`${MONDAY}T00:00:00Z`));
      expect(recipes.find((r) => r.id === recipe._id.toString())).toMatchObject({ allergens: ['gluten', 'milk', 'mustard', 'sesame', 'soy'], jainSafe: false });
      expect((await user.call('get', `/recipes/${recipe._id.toString()}`)).body).toMatchObject({ allergens: ['milk', 'soy'], mayContain: ['gluten', 'mustard', 'sesame'] });
    } finally {
      await RecipeModel.collection.updateOne({ _id: recipe._id }, { $set: { seasonings: recipe.seasonings, computed: recipe.computed } });
    }
  });
});

describe('gluten and mustard allergies', () => {
  const OUT = { gluten: 'hing', mustard: 'mustard_seeds' } as const;
  /** The whole truth about a dish, straight from the database: its foods and every masala on it. */
  async function sourcesOf(recipeId: string, allergen: 'gluten' | 'mustard') {
    const recipe = (await RecipeModel.findById(recipeId).lean())!;
    const foods = await FoodModel.find({ _id: { $in: recipe.ingredients.map((i) => i.foodId) } }).lean();
    const mixes = { gluten: ['hing', 'sambar_powder', 'chaat_masala', 'goda_masala'], mustard: ['mustard_seeds', 'sambar_powder', 'goda_masala'] }[allergen];
    return {
      foods: foods.filter((f) => f.allergens.includes(allergen)).map((f) => f.name),
      masala: (recipe.seasonings ?? []).filter((s) => mixes.includes(s.id)).map((s) => s.id),
    };
  }
  async function checkPlan(plan: Json, allergen: 'gluten' | 'mustard') {
    let notes = 0;
    for (const meal of mealsOf(plan).filter((m) => m.kind === 'recipe')) {
      const { foods, masala } = await sourcesOf(meal.recipeId, allergen);
      expect(foods, meal.name).toEqual([]);
      expect(masala.filter((id) => id !== OUT[allergen]), meal.name).toEqual([]);
      expect(meal.leaveOut, meal.name).toEqual(masala.length > 0 ? [OUT[allergen]] : undefined);
      expect(meal.allergyAlert, meal.name).toBeUndefined();
      if (meal.leaveOut) notes += 1;
    }
    expect(notes).toBeGreaterThan(5);
  }

  it.each(['gluten', 'mustard'] as const)('%s: a full week, and every dish with hing or mustard seeds says so, also after a swap', async (allergen) => {
    const user = await newUser({ allergens: [allergen] });
    let plan = await user.plan();
    expect(plan.days.every((d: Json) => d.checkPassed && new Set(d.meals.map((m: Json) => m.slot)).size === 4)).toBe(true);
    await checkPlan(plan, allergen);
    for (const slot of ['breakfast', 'lunch', 'snack', 'dinner']) {
      const response = await user.call('post', `/plans/${plan.id}/swap`, { date: MONDAY, slot });
      if (response.status === 409) continue; // no other dish: the plan stays as it is
      expect(response.status).toBe(200);
      plan = response.body;
    }
    await checkPlan(plan, allergen);
    await checkPlan((await user.call('get', '/plans/current')).body, allergen);
    await checkPlan((await user.call('post', `/plans/${plan.id}/approve`)).body, allergen);
  }, 60_000);

  it('a user without the allergy sees no note', async () => {
    const plan = await (await newUser({ allergens: ['peanut'] })).plan();
    for (const meal of mealsOf(plan)) expect([meal.leaveOut, meal.allergyAlert]).toEqual([undefined, undefined]);
  });

  it('the recipe has no hing in its steps or allergens, and others still see both', async () => {
    const recipe = (await RecipeModel.findOne({ name: /^Rajma Chawal \(/ }))!;
    const steps = ['Boil the rajma.', 'Heat oil, add cumin and a pinch of hing.', 'Add mustard seeds and let them splutter.', 'Serve with rice.'];
    await RecipeModel.updateOne({ _id: recipe._id }, { steps });
    try {
      const get = async (allergens: string[]) => (await (await newUser({ allergens })).call('get', `/recipes/${recipe.id}`)).body;
      expect(await get(['gluten'])).toMatchObject({ leaveOut: ['hing'], allergens: [], mayContain: ['mustard'], steps: ['Boil the rajma.', 'Heat oil, add cumin.', steps[2], steps[3]] });
      expect(await get(['gluten', 'mustard'])).toMatchObject({ leaveOut: ['hing', 'mustard_seeds'], allergens: [], mayContain: [], steps: ['Boil the rajma.', 'Heat oil, add cumin.', 'Serve with rice.'] });
      const other = await get([]);
      expect(other).toMatchObject({ steps, allergens: [], mayContain: ['gluten', 'mustard'] });
      expect(other).not.toHaveProperty('leaveOut');
    } finally {
      await RecipeModel.updateOne({ _id: recipe._id }, { steps: [] });
    }
  });

  it('an allergy added after the plan was approved: notes on dishes that can be changed, a warning on the others', async () => {
    const user = await newUser();
    const plan = await user.plan();
    await user.call('post', `/plans/${plan.id}/approve`);
    await ProfileModel.updateOne({ userId: user.id }, { allergens: ['gluten'] });
    const now = (await user.call('get', '/plans/current')).body;
    let alerts = 0;
    for (const meal of mealsOf(now).filter((m) => m.kind === 'recipe')) {
      const { foods, masala } = await sourcesOf(meal.recipeId, 'gluten');
      const unsafe = foods.length > 0 || masala.some((id) => id !== 'hing');
      expect(meal.allergyAlert, meal.name).toEqual(unsafe ? ['gluten'] : undefined);
      expect(meal.leaveOut, meal.name).toEqual(!unsafe && masala.length > 0 ? ['hing'] : undefined);
      if (!unsafe) continue;
      alerts += 1;
      expect((await user.call('get', `/recipes/${meal.recipeId}`)).body.allergyAlert).toEqual(['gluten']);
    }
    expect(alerts).toBeGreaterThan(0);
  });

  it('oats are blocked until the food is certified gluten-free', async () => {
    const user = await newUser({ allergens: ['gluten'] });
    const oats = async () => {
      const { recipes } = await loadPlannerContext(await loadEligibleProfile(user.id), clock, new Date(`${MONDAY}T00:00:00Z`));
      return recipes.find((r) => r.name.startsWith('Peanut Banana Oats'))!.allergens;
    };
    expect(await oats()).toContain('gluten');
    const admin = signAccessToken((await UserModel.create({ phone: '+919999900001', role: 'admin', tokenVersion: 0 }))._id.toString(), 'admin', JWT_SECRET);
    const mark = async (certifiedGlutenFree: boolean) => request(app).patch(`/api/v1/admin/foods/${await foodId('Oats')}`).set('Authorization', `Bearer ${admin}`).send({ certifiedGlutenFree });
    try {
      expect((await mark(true)).body.certifiedGlutenFree).toBe(true);
      expect(await oats()).not.toContain('gluten');
      const recipe = (await RecipeModel.findOne({ name: /^Peanut Banana Oats/ }))!;
      expect((await user.call('get', `/recipes/${recipe.id}`)).body.ingredients.map((i: Json) => i.name)).toContain('Oats, certified gluten-free');
    } finally {
      await mark(false);
    }
    expect(await oats()).toContain('gluten');
  });

  it('a kind message when the safe dishes cannot meet the targets, and nothing is saved', async () => {
    // Every allergy at once: almost nothing is left
    const allergens = ['gluten', 'mustard', 'milk', 'soy', 'peanut', 'sesame'];
    const user = await newUser({ allergens, dietType: 'vegan', mainGoal: 'build_muscle', targets: { ...TARGETS, calories: 3000, protein: 150, fat: 80, carbs: 420 } });
    const response = await user.call('post', '/plans');
    expectError(response, 409, 'NO_SAFE_PLAN');
    expect(response.body.error.message).toMatch(/never relax an allergy rule/);
    expect(await MealPlanModel.countDocuments({ userId: user.id })).toBe(0);
  }, 30_000);
});

describe('a dish that does not fit the diet type any more', () => {
  const rank = ['vegan', 'veg', 'egg', 'nonveg'];
  /** Worked out here from the saved flags, not with the code under test. */
  async function fits(meal: Json, diet: 'jain' | 'veg' | 'vegan') {
    const food = meal.kind === 'side' ? (await FoodModel.findById(meal.foodId).lean())! : (await RecipeModel.findById(meal.recipeId).lean())!.computed;
    return rank.indexOf(food.dietType) <= rank.indexOf(diet === 'vegan' ? 'vegan' : 'veg') && (diet !== 'jain' || food.jainSafe);
  }

  it.each(['jain', 'veg', 'vegan'] as const)('%s: only the dishes that do not fit have the note, and the saved plan stays the same', async (diet) => {
    const user = await newUser({ dietType: 'nonveg', targets: { ...TARGETS, protein: 90 } });
    const plan = await user.plan();
    await user.call('post', `/plans/${plan.id}/approve`);
    const saved = JSON.stringify(await MealPlanModel.findById(plan.id).lean());
    for (const meal of mealsOf((await user.call('get', '/plans/current')).body)) expect(meal.dietAlert).toBeUndefined();

    await ProfileModel.updateOne({ userId: user.id }, { dietType: diet });
    let alerts = 0;
    for (const meal of mealsOf((await user.call('get', '/plans/current')).body)) {
      const ok = await fits(meal, diet);
      expect(meal.dietAlert, meal.name).toBe(ok ? undefined : diet);
      if (ok) continue;
      alerts += 1;
      if (meal.kind === 'recipe') expect((await user.call('get', `/recipes/${meal.recipeId}`)).body.dietAlert).toBe(diet);
    }
    expect(alerts).toBeGreaterThan(0);
    expect(JSON.stringify(await MealPlanModel.findById(plan.id).lean())).toBe(saved);
  });

  it('a dish that is no longer Jain-safe: a note for a Jain user, not for a veg user, and a swap removes it', async () => {
    const [jain, veg] = [await newUser({ dietType: 'jain' }), await newUser()];
    const plan = await jain.plan();
    for (const meal of mealsOf(plan)) expect(meal.dietAlert, meal.name).toBeUndefined();
    const meal = mealsOf(plan).find((m) => m.kind === 'recipe' && recipeIdsOf(plan).filter((id) => id === m.recipeId).length === 1);
    const date = plan.days.find((d: Json) => d.meals.includes(meal)).date;
    await RecipeModel.updateOne({ _id: meal.recipeId }, { 'computed.jainSafe': false });
    try {
      const now = mealsOf((await jain.call('get', '/plans/current')).body);
      expect(now.filter((m) => m.dietAlert).map((m) => [m.recipeId, m.dietAlert])).toEqual([[meal.recipeId, 'jain']]);
      expect((await veg.call('get', `/recipes/${meal.recipeId}`)).body.dietAlert).toBeUndefined();

      const swapped = await jain.call('post', `/plans/${plan.id}/swap`, { date, slot: meal.slot });
      expect(swapped.status, JSON.stringify(swapped.body)).toBe(200);
      expect(mealsOf(swapped.body).filter((m) => m.dietAlert)).toEqual([]);
    } finally {
      await RecipeModel.updateOne({ _id: meal.recipeId }, { 'computed.jainSafe': true });
    }
  });

  it('a side that does not fit has the note too, also when its Food row is wrong', async () => {
    const user = await newUser({ targets: { ...TARGETS, protein: 90 } });
    // Weeks are random, and some need no protein side: build until one has it.
    for (let i = 0; i < 20 && !mealsOf(await user.plan()).some((m) => m.kind === 'side'); i++);
    await ProfileModel.updateOne({ userId: user.id }, { dietType: 'vegan' });
    const before = await FoodModel.find({ name: { $in: ['Curd', 'Milk'] } }).lean();
    await FoodModel.updateMany({ name: { $in: ['Curd', 'Milk'] } }, { dietType: 'vegan' });
    try {
      const sides = mealsOf((await user.call('get', '/plans/current')).body).filter((m) => m.kind === 'side');
      expect(sides.length).toBeGreaterThan(0);
      for (const side of sides) expect(side.dietAlert, side.name).toBe('vegan');
    } finally {
      for (const { _id, dietType } of before) await FoodModel.updateOne({ _id }, { dietType });
    }
  });
});

describe('what the planner learns', () => {
  const contextOf = async (userId: string, weekStart: string) =>
    loadPlannerContext(await loadEligibleProfile(userId), clock, new Date(`${weekStart}T00:00:00Z`));

  it('counts approved meals before the new week as eaten', async () => {
    const user = await newUser();
    const plan = await user.plan();
    await user.call('post', `/plans/${plan.id}/approve`);
    expect((await contextOf(user.id, MONDAY)).recentMeals).toEqual([]);
    const next = await contextOf(user.id, '2026-06-22');
    expect(next.recentMeals).toHaveLength(recipeIdsOf(plan).length);
    expect([...next.eatenRecipeIds!].sort()).toEqual([...new Set(recipeIdsOf(plan))].sort());
    // Sunday 21 June is 6 days after "today", so it is 1 day before the new week
    expect(Math.min(...next.recentMeals!.map((m) => m.daysAgo))).toBe(-6);
  });

  it('uses the newest feedback of a recipe, and only from this user', async () => {
    const [user, other] = [await newUser(), await newUser()];
    const [a, b] = (await RecipeModel.find().limit(2)).map((r) => r.id as string);
    for (const rating of ['never', 'like']) await user.call('post', `/recipes/${a}/feedback`, { rating });
    await user.call('post', `/recipes/${b}/feedback`, { rating: 'dislike', reason: 'taste' });
    const mine = await contextOf(user.id, MONDAY);
    expect(mine.likedRecipeIds).toEqual([a]);
    expect(mine.profile.neverRecipeIds).toEqual([]);
    expect(mine.profile.dislikes.map((d) => d.recipeId)).toEqual([b]);
    const theirs = await contextOf(other.id, MONDAY);
    expect([theirs.likedRecipeIds, theirs.profile.dislikes]).toEqual([[], []]);
  });
});

describe('GET /recipes/:id', () => {
  /** Sets a recipe's status for one test, and always puts it back to approved. */
  async function withStatus(id: string, status: 'draft' | 'retired', run: () => Promise<void>) {
    await RecipeModel.updateOne({ _id: id }, { status });
    try {
      await run();
    } finally {
      await RecipeModel.updateOne({ _id: id }, { status: 'approved' });
    }
  }

  it('returns an approved recipe per serving, with food names, steps and cooking time', async () => {
    const user = await newUser();
    const recipe = (await RecipeModel.findOne({ name: 'Dal Tadka (Tempered Lentils)' }))!;
    await RecipeModel.updateOne({ _id: recipe._id }, { steps: ['Boil the dal.', 'Add the tadka.'], cookMinutes: 25 });
    try {
      const response = await user.call('get', `/recipes/${recipe.id}`);
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ id: recipe.id, name: 'Dal Tadka (Tempered Lentils)', steps: ['Boil the dal.', 'Add the tadka.'], cookMinutes: 25 });
      expect(response.body.ingredients[0]).toEqual({ foodId: recipe.ingredients[0]!.foodId.toString(), name: 'Toor Dal (Pigeon Peas)', rawGrams: 53 });
      expect(response.body.nutrition.kcal).toBe(recipe.computed.nutrition.kcal);
    } finally {
      await RecipeModel.updateOne({ _id: recipe._id }, { steps: [], cookMinutes: null });
    }
  });

  it('a recipe without steps or time says so with empty values', async () => {
    const user = await newUser();
    const recipe = (await RecipeModel.findOne())!;
    expect((await user.call('get', `/recipes/${recipe.id}`)).body).toMatchObject({ steps: [], cookMinutes: null });
  });

  it('shows allergens from the masala: certain ones, and ones that may be there', async () => {
    const user = await newUser();
    const get = async (name: string) => (await user.call('get', `/recipes/${(await RecipeModel.findOne({ name: new RegExp(`^${name} \\(`) }))!.id}`)).body;
    expect(await get('Kadhi Chawal')).toMatchObject({ allergens: ['gluten', 'milk', 'mustard'], mayContain: [] });
    expect(await get('Soya Rassa with Bhakri')).toMatchObject({ allergens: ['soy'], mayContain: ['gluten', 'mustard', 'sesame'] });
    // Roti has gluten for certain, so it is not in both lists
    expect(await get('Soya Matar with Roti')).toMatchObject({ allergens: ['gluten', 'soy'], mayContain: ['mustard'] });
  });

  it('never returns a draft recipe, or one that does not exist', async () => {
    const user = await newUser();
    const plan = await user.plan();
    const inPlan = recipeIdsOf(plan)[0]!;
    await withStatus(inPlan, 'draft', async () => {
      expectError(await user.call('get', `/recipes/${inPlan}`), 404, 'NOT_FOUND');
    });
    expectError(await user.call('get', `/recipes/${new Types.ObjectId().toString()}`), 404, 'NOT_FOUND');
  });

  it("a retired recipe opens only for a user whose own plan has it", async () => {
    const owner = await newUser();
    const other = await newUser();
    const plan = await owner.plan();
    const inPlan = recipeIdsOf(plan)[0]!;
    await other.plan();
    await MealPlanModel.updateMany({ userId: other.id }, { $pull: { 'days.$[].meals': { recipeId: new Types.ObjectId(inPlan) } } });
    await withStatus(inPlan, 'retired', async () => {
      expect((await owner.call('get', `/recipes/${inPlan}`)).status).toBe(200);
      expectError(await other.call('get', `/recipes/${inPlan}`), 404, 'NOT_FOUND');
    });
  });
});

describe('POST /recipes/:id/feedback', () => {
  it('saves a reason and an ingredient of the recipe', async () => {
    const user = await newUser();
    const recipe = (await RecipeModel.findOne())!;
    const ingredientId = recipe.ingredients[0]!.foodId.toString();
    const response = await user.call('post', `/recipes/${recipe.id}/feedback`, { rating: 'dislike', reason: 'ingredient', ingredientId });
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ recipeId: recipe.id, rating: 'dislike', reason: 'ingredient', ingredientId });
    expect(await RecipeFeedbackModel.countDocuments({ userId: user.id })).toBe(1);
  });

  it('rejects bad feedback', async () => {
    const user = await newUser();
    const recipe = (await RecipeModel.findOne())!;
    const send = (body: object, id = recipe.id as string) => user.call('post', `/recipes/${id}/feedback`, body);
    expectError(await send({ rating: 'love' }), 400, 'INVALID_BODY');
    expectError(await send({ rating: 'dislike', reason: 'ingredient' }), 400, 'INVALID_BODY');
    expectError(await send({ rating: 'dislike', reason: 'ingredient', ingredientId: new Types.ObjectId().toString() }), 400, 'UNKNOWN_INGREDIENT');
    expectError(await send({ rating: 'like' }, new Types.ObjectId().toString()), 404, 'NOT_FOUND');
    await RecipeModel.updateOne({ _id: recipe._id }, { status: 'draft' });
    try {
      expectError(await send({ rating: 'like' }), 404, 'NOT_FOUND');
    } finally {
      await RecipeModel.updateOne({ _id: recipe._id }, { status: 'approved' });
    }
    expect(await RecipeFeedbackModel.countDocuments()).toBe(0);
  });
});

describe('PUT /profile/pinned-meals and /profile/avoid-foods', () => {
  it('replace the whole list of this user only', async () => {
    const [user, other] = [await newUser(), await newUser()];
    const recipe = (await RecipeModel.findOne({ hidden: { $ne: true }, mealTypes: 'lunch' }))!;
    const pin = { recipeId: recipe.id as string, weekday: 0, slot: 'lunch' };
    expect((await user.call('put', '/profile/pinned-meals', { pinnedMeals: [pin] })).body.pinnedMeals).toEqual([pin]);
    const avoid = [await foodId('Onion')];
    expect((await user.call('put', '/profile/avoid-foods', { avoidFoodIds: avoid })).body).toMatchObject({ avoidFoodIds: avoid, pinnedMeals: [pin] });
    expect((await other.call('get', '/profile')).body).toMatchObject({ avoidFoodIds: [], pinnedMeals: [] });
    expect((await user.call('put', '/profile/pinned-meals', { pinnedMeals: [] })).body.pinnedMeals).toEqual([]);
  });

  it('reject what does not exist or does not fit', async () => {
    const user = await newUser();
    const recipe = (await RecipeModel.findOne({ hidden: { $ne: true }, mealTypes: ['lunch'] })) ?? (await RecipeModel.findOne({ hidden: { $ne: true }, mealTypes: { $ne: 'breakfast' } }))!;
    const pin = (extra: object) => user.call('put', '/profile/pinned-meals', { pinnedMeals: [{ recipeId: recipe.id, weekday: 0, slot: recipe.mealTypes[0], ...extra }] });
    expectError(await pin({ slot: 'breakfast' }), 400, 'WRONG_SLOT');
    expectError(await pin({ recipeId: new Types.ObjectId().toString() }), 400, 'UNKNOWN_RECIPE');
    expectError(await pin({ kcal: 5 }), 400, 'INVALID_BODY');
    await RecipeModel.updateOne({ _id: recipe._id }, { status: 'draft' });
    try {
      expectError(await pin({}), 400, 'UNKNOWN_RECIPE');
    } finally {
      await RecipeModel.updateOne({ _id: recipe._id }, { status: 'approved' });
    }
    const onion = await foodId('Onion');
    expectError(await user.call('put', '/profile/avoid-foods', { avoidFoodIds: [new Types.ObjectId().toString()] }), 400, 'UNKNOWN_FOOD');
    expectError(await user.call('put', '/profile/avoid-foods', { avoidFoodIds: [onion, onion] }), 400, 'INVALID_BODY');
  });
});

describe('GET /plans/:id/grocery-list', () => {
  type User = Awaited<ReturnType<typeof newUser>>;
  async function approvedPlan(user: User) {
    const plan = await user.plan();
    expect((await user.call('post', `/plans/${plan.id}/approve`)).status).toBe(200);
    return plan;
  }
  async function listOf(user: User, planId: string): Promise<Json> {
    const response = await user.call('get', `/plans/${planId}/grocery-list`);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    return response.body;
  }
  const line = (list: Json, name: string): Json => list.items.find((i: Json) => i.name === name);

  it('is raw grams x portion x household size, sides included, in packs that cover it', async () => {
    const user = await newUser({ householdSize: 3, weeklyBudgetInr: 9000, targets: { ...TARGETS, protein: 125 }, treatMealsPerWeek: 1 });
    const plan = await approvedPlan(user);
    const list = await listOf(user, plan.id);
    expect(list).toMatchObject({ planId: plan.id, weekStart: MONDAY, householdSize: 3, unpricedCount: 0, hasEstimates: true });

    // Work it out again from the plan the user sees
    const recipes = new Map((await RecipeModel.find().lean()).map((r) => [r._id.toString(), r]));
    const foodDocs = await FoodModel.find().lean();
    const foods = new Map(foodDocs.map((f) => [f._id.toString(), f.displayName ?? f.name]));
    // Fruit is bought with its peel.
    const ediblePart = new Map(foodDocs.map((f) => [f._id.toString(), f.ediblePart ?? 1]));
    const expected = new Map<string, number>();
    const add = (id: string, grams: number) => expected.set(id, (expected.get(id) ?? 0) + (grams / ediblePart.get(id)!) * 3);
    for (const meal of mealsOf(plan)) {
      if (meal.kind === 'recipe') for (const i of recipes.get(meal.recipeId)!.ingredients) add(i.foodId.toString(), i.rawGrams * meal.portion);
      if (meal.kind === 'side') add(meal.foodId, { 'Dahi (Curd)': 150, 'Doodh (Milk)': 240, 'Anda (Egg)': 100 }[meal.name as string]!);
    }
    expect(mealsOf(plan).some((m) => m.kind === 'side')).toBe(true);
    expect(list.items.map((i: Json) => i.foodId).sort()).toEqual([...expected.keys()].sort());

    let total = 0;
    for (const item of list.items) {
      expect(item.name).toBe(foods.get(item.foodId));
      expect(Math.abs(item.neededGrams - expected.get(item.foodId)!)).toBeLessThan(0.11);
      expect(item.packGrams).toBeGreaterThanOrEqual(item.toBuyGrams);
      expect(item.isEstimate).toBe(true);
      const shop = (await GroceryItemModel.findOne({ foodIds: item.foodId }))!;
      expect(item.costInr).toBeCloseTo((item.packGrams / 100) * shop.pricePer100g, 2);
      total += item.costInr;
    }
    expect(list.totalCostInr).toBeCloseTo(total, 2);
    expect(list.usedCostInr).toBeLessThanOrEqual(list.totalCostInr);
  });

  it('subtracts the pantry, as it is when the list is opened', async () => {
    const user = await newUser();
    const plan = await approvedPlan(user);
    const before = await listOf(user, plan.id);
    const [first, second] = before.items;
    await user.call('put', '/pantry', { items: [{ foodId: first.foodId, grams: 90_000 }, { foodId: second.foodId, grams: 10 }] });
    const after = await listOf(user, plan.id);
    expect(line(after, first.name)).toMatchObject({ neededGrams: first.neededGrams, pantryGrams: 90_000, toBuyGrams: 0, packs: [], costInr: 0, isEstimate: false });
    expect(line(after, second.name).toBuyGrams).toBeCloseTo(Math.max(0, second.neededGrams - 10), 1);
    expect(after.totalCostInr).toBeLessThan(before.totalCostInr);
  });

  it('keeps the approved grams when recipes or the household change later, but uses the new price', async () => {
    const user = await newUser();
    const plan = await approvedPlan(user);
    const before = await listOf(user, plan.id);
    const recipeId = recipeIdsOf(plan)[0];
    const saved = (await RecipeModel.findById(recipeId))!.toObject();
    const shop = (await GroceryItemModel.findOne({ foodIds: before.items[0].foodId }))!;
    await RecipeModel.deleteOne({ _id: recipeId });
    await ProfileModel.updateOne({ userId: user.id }, { householdSize: 5 });
    await GroceryItemModel.updateOne({ _id: shop._id }, { pricePer100g: shop.pricePer100g * 2, priceSource: 'manual', priceCheckedAt: new Date() });
    try {
      const after = await listOf(user, plan.id);
      expect(after.items.map((i: Json) => i.neededGrams)).toEqual(before.items.map((i: Json) => i.neededGrams));
      expect(after.householdSize).toBe(1);
      expect(after.items[0]).toMatchObject({ costInr: before.items[0].costInr * 2, isEstimate: false });
    } finally {
      await RecipeModel.create(saved);
      await GroceryItemModel.updateOne({ _id: shop._id }, { $set: { pricePer100g: shop.pricePer100g, priceSource: 'mock' }, $unset: { priceCheckedAt: 1 } });
    }
  });

  it('shows a food without a price, and counts it', async () => {
    const user = await newUser();
    const plan = await approvedPlan(user);
    const target = (await listOf(user, plan.id)).items[0];
    const shop = (await GroceryItemModel.findOne({ foodIds: target.foodId }))!.toObject();
    await GroceryItemModel.deleteOne({ _id: shop._id });
    try {
      const list = await listOf(user, plan.id);
      expect(list.unpricedCount).toBe(1);
      expect(line(list, target.name)).toMatchObject({ toBuyGrams: target.toBuyGrams, itemName: null, costInr: null });
    } finally {
      await GroceryItemModel.create(shop);
    }
  });

  it('is only for the owner, and only for an approved plan', async () => {
    const [owner, other] = [await newUser(), await newUser()];
    const plan = await owner.plan();
    expectError(await owner.call('get', `/plans/${plan.id}/grocery-list`), 409, 'PLAN_NOT_APPROVED');
    await owner.call('post', `/plans/${plan.id}/approve`);
    expectError(await other.call('get', `/plans/${plan.id}/grocery-list`), 404, 'NOT_FOUND');
    expectError(await owner.call('get', '/plans/nope/grocery-list'), 400, 'INVALID_ID');
  });

  it('a plan approved before this step says to build a new plan, and does not block that', async () => {
    const user = await newUser();
    const old = await approvedPlan(user);
    await MealPlanModel.updateOne({ _id: old.id }, { $unset: { grocery: 1 } });
    const response = await user.call('get', `/plans/${old.id}/grocery-list`);
    expectError(response, 409, 'GROCERY_LIST_UNAVAILABLE');
    expect(response.body.error.message).toMatch(/build a new plan/i);

    const fresh = await user.plan();
    expect((await user.call('get', '/plans/current')).body.id).toBe(fresh.id);
    expect((await user.call('post', `/plans/${fresh.id}/approve`)).status).toBe(200);
    expect((await listOf(user, fresh.id)).items.length).toBeGreaterThan(0);
    expectError(await user.call('post', '/plans'), 409, 'PLAN_ALREADY_APPROVED');
  });
});

describe('/pantry', () => {
  it('starts empty, is replaced as a whole, and belongs to one user', async () => {
    const [user, other] = [await newUser(), await newUser()];
    const [rice, ghee] = await Promise.all([foodId('Rice'), foodId('Ghee')]);
    expect((await user.call('get', '/pantry')).body).toEqual({ items: [] });
    await user.call('put', '/pantry', { items: [{ foodId: rice, grams: 500 }] });
    const saved = await user.call('put', '/pantry', { items: [{ foodId: ghee, grams: 40.5 }] });
    expect(saved.body).toEqual({ items: [{ foodId: ghee, name: 'Ghee (Clarified Butter)', grams: 40.5 }] });
    expect((await user.call('get', '/pantry')).body).toEqual(saved.body);
    expect((await other.call('get', '/pantry')).body).toEqual({ items: [] });
  });

  it('is not changed by approving a plan', async () => {
    const user = await newUser();
    const items = [{ foodId: await foodId('Rice'), grams: 500 }];
    await user.call('put', '/pantry', { items });
    const plan = await user.plan();
    await user.call('post', `/plans/${plan.id}/approve`);
    expect((await user.call('get', '/pantry')).body.items).toMatchObject(items);
  });

  it('rejects bad items', async () => {
    const user = await newUser();
    const rice = await foodId('Rice');
    const put = (items: object[]) => user.call('put', '/pantry', { items });
    expectError(await put([{ foodId: new Types.ObjectId().toString(), grams: 5 }]), 400, 'UNKNOWN_FOOD');
    expectError(await put([{ foodId: rice, grams: 0 }]), 400, 'INVALID_BODY');
    expectError(await put([{ foodId: rice, grams: 5 }, { foodId: rice, grams: 6 }]), 400, 'INVALID_BODY');
    expectError(await put([{ foodId: rice, grams: 5, userId: rice }]), 400, 'INVALID_BODY');
  });
});
