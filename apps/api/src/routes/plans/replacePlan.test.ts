import { readFile } from 'node:fs/promises';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { Types } from 'mongoose';
import { createApp } from '../../app.js';
import { FoodModel } from '../../models/Food.js';
import { InstamartOrderModel } from '../../models/Instamart.js';
import { MealHistoryModel } from '../../models/MealHistory.js';
import { MealPlanModel } from '../../models/MealPlan.js';
import { PantryModel } from '../../models/Pantry.js';
import { ProfileModel } from '../../models/Profile.js';
import { RecipeModel } from '../../models/Recipe.js';
import { UserModel } from '../../models/User.js';
import { importSampleData } from '../../seed.js';
import { MockGoalParser } from '../../services/goal/GoalParser.js';
import { openBuiltWith, sealBuiltWith } from '../../services/planner/builtWith.js';
import { MockGoogleVerifier } from '../../services/google/GoogleVerifier.js';
import { ConsoleSmsProvider } from '../../services/sms/SmsProvider.js';
import { startMongoMemory, stopMongoMemory } from '../../test/mongoMemory.js';
import { signAccessToken } from '../auth/jwtUtils.js';

// Changing calories or budget, and then a new plan in place of an approved one. Made-up users and sample recipes only.

const JWT_SECRET = 'test-jwt-secret-32-characters-long!!';
const MONDAY = '2026-06-15';
const WEDNESDAY = '2026-06-17';
const THURSDAY = '2026-06-18';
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
  clock = new Date(`${MONDAY}T06:00:00Z`);
  app = createApp({
    webOrigin: 'http://localhost:5173', logger: pino({ level: 'silent' }), isProduction: false, jwtSecret: JWT_SECRET,
    jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!', otpSecret: 'test-otp-secret-16c', smsProvider: new ConsoleSmsProvider(),
    goalParser: new MockGoalParser(), googleVerifier: new MockGoogleVerifier(), healthEncryptionKey: 'a'.repeat(64), now: () => clock,
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all([UserModel, ProfileModel, PantryModel, MealPlanModel, MealHistoryModel, InstamartOrderModel].map((m) => (m as typeof UserModel).deleteMany({})));
});

const TARGETS = { calcVersion: '1.0.0', calories: 1800, protein: 70, fat: 50, carbs: 268, bmr: 1300, tdee: 1800 };
const goTo = (date: string) => (clock = new Date(`${date}T06:00:00Z`));
const expectError = (response: { status: number; body: Json }, status: number, code: string) =>
  expect([response.status, response.body.error?.code], JSON.stringify(response.body)).toEqual([status, code]);

async function newUser(extra: Record<string, unknown> = {}) {
  const user = await UserModel.create({ phone: `+91880${String(++phone).padStart(7, '0')}`, role: 'user', tokenVersion: 0 });
  await ProfileModel.create({
    userId: user._id, mainGoal: 'eat_healthy', addOns: [], age: 30, sex: 'female', heightCm: 160, weightKg: 60,
    activityLevel: 'light', workoutDaysPerWeek: 2, dietType: 'veg', allergens: [], dislikes: [], foodStyle: 'home',
    region: 'pan_indian', weeklyBudgetInr: 3000, householdSize: 1, treatMealsPerWeek: 0, healthEligible: true,
    dataProcessingConsent: true, aboutYouComplete: true, targets: TARGETS, ...extra,
  });
  const id = user._id.toString();
  const token = signAccessToken(id, 'user', JWT_SECRET);
  const call = (method: 'get' | 'post' | 'put' | 'delete', path: string, body?: object) => {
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
    grocery: (planId: string) => ok('get', `/plans/${planId}/grocery-list`),
    /** An approved plan from Monday, and on `day` a draft that will replace it. */
    async withDraft(day = WEDNESDAY) {
      const old = await ok('post', '/plans');
      await ok('post', `/plans/${old.id}/approve`);
      goTo(day);
      const draft = await ok('post', '/plans', { replaceApproved: true });
      return { old: await ok('get', '/plans/current'), draft };
    },
  };
}
const history = (userId: string) => MealHistoryModel.find({ userId }).sort({ date: 1, slot: 1, recipeId: 1 }).lean();
const day = (text: string) => new Date(`${text}T00:00:00Z`);

describe('a new plan uses the new calories and budget', () => {
  it('and remembers what it was built with', async () => {
    const user = await newUser();
    const first = await user.ok('post', '/plans');
    expect(first.builtWith).toEqual({ calories: 1800, protein: 70, fat: 50, carbs: 268, weeklyBudgetInr: 3000 });
    await user.ok('put', '/profile/calories', { calories: 1980 });
    await user.ok('put', '/profile/budget', { weeklyBudgetInr: 2200, householdSize: 1, treatMealsPerWeek: 0 });
    // Nothing is remade by itself
    expect(await user.current()).toEqual(first);

    const next = await user.ok('post', '/plans');
    expect(next.builtWith).toMatchObject({ calories: 1980, protein: 70, weeklyBudgetInr: 2200 });
    for (const d of next.days.filter((x: Json) => x.checkPassed)) {
      expect(d.totals.kcal).toBeGreaterThanOrEqual(1980 * 0.9);
      expect(d.totals.kcal).toBeLessThanOrEqual(1980 * 1.1);
    }
    expect(next.summary.averages.kcal).toBeGreaterThan(1800); // the old target. The new one is 1980, and a day may be 10% off: 1782 to 2178
  });

  it('old plans without saved numbers still open, without them', async () => {
    const user = await newUser({ weeklyBudgetInr: 600, householdSize: 4 });
    const plan = await user.ok('post', '/plans');
    await MealPlanModel.updateOne({ _id: plan.id }, { $unset: { builtWith: 1 } });
    const old = await user.current();
    expect(old.id).toBe(plan.id);
    expect(old).not.toHaveProperty('builtWith');
  });

  it('a day that misses protein says how much', async () => {
    const user = await newUser({ mainGoal: 'lose', dietType: 'vegan', targets: { ...TARGETS, protein: 125 } });
    const plan = await user.ok('post', '/plans');
    const missed = plan.days.filter((d: Json) => d.misses.some((m: Json) => m.rule === 'protein'));
    expect(missed.length).toBeGreaterThan(0);
    for (const d of missed) {
      expect(d.misses.find((m: Json) => m.rule === 'protein')).toEqual({ rule: 'protein', direction: 'low', amount: Math.round(125 - d.totals.protein) });
    }
  });
});

describe('an approved plan stays until the user confirms', () => {
  it('is never replaced without being asked', async () => {
    const user = await newUser();
    const plan = await user.ok('post', '/plans');
    await user.approve(plan.id);
    await user.ok('put', '/profile/calories', { calories: 1900 });
    for (const body of [{}, { cheaper: true }]) expectError(await user.call('post', '/plans', body), 409, 'PLAN_ALREADY_APPROVED');
    expect(await user.current()).toMatchObject({ id: plan.id, status: 'approved' });
  });

  it('stays active, with its grocery list, while the draft waits', async () => {
    const user = await newUser();
    const { old, draft } = await user.withDraft();
    expect(old).toMatchObject({ status: 'approved', weekStart: MONDAY, pendingDraft: draft });
    expect(draft).toMatchObject({ status: 'draft', weekStart: THURSDAY });
    expect((await user.grocery(old.id)).items.length).toBeGreaterThan(0);
    expectError(await user.call('get', `/plans/${draft.id}/grocery-list`), 409, 'PLAN_NOT_APPROVED');
  });

  it('"Keep my old plan" deletes the draft only', async () => {
    const user = await newUser();
    const { old, draft } = await user.withDraft();
    const other = await newUser();
    expectError(await other.call('delete', `/plans/${draft.id}`), 404, 'NOT_FOUND');
    expectError(await user.call('delete', `/plans/${old.id}`), 409, 'PLAN_APPROVED');
    expect((await user.call('delete', `/plans/${draft.id}`)).status).toBe(204);
    const after = await user.current();
    expect(after).toMatchObject({ id: old.id, status: 'approved' });
    expect(after).not.toHaveProperty('pendingDraft');
  });

  it('if the draft is never approved, the old plan simply runs out and the draft is still there', async () => {
    const user = await newUser();
    const { draft } = await user.withDraft();
    goTo('2026-06-22');
    expect((await user.current()).id).toBe(draft.id);
    expect((await user.approve(draft.id)).status).toBe('approved');
  });

  it('an approved plan from before grocery lists is replaced too, so two are never active', async () => {
    const user = await newUser();
    const legacy = await user.ok('post', '/plans');
    await user.approve(legacy.id);
    await MealPlanModel.updateOne({ _id: legacy.id }, { $unset: { grocery: 1, builtWith: 1 } });
    const draft = await user.ok('post', '/plans', { replaceApproved: true });
    expect(await user.current()).toMatchObject({ id: legacy.id, status: 'approved', pendingDraft: { id: draft.id } });
    await user.approve(draft.id);
    expect((await user.current()).id).toBe(draft.id);
    expectError(await user.call('post', `/plans/${legacy.id}/approve`), 409, 'PLAN_REPLACED');
  });

  it('will not take over from two approved plans at once', async () => {
    const user = await newUser();
    const first = await user.ok('post', '/plans');
    await user.approve(first.id);
    const next = await user.ok('post', '/plans', { weekStart: '2026-06-22' });
    await user.approve(next.id);
    goTo(WEDNESDAY);
    expectError(await user.call('post', '/plans', { replaceApproved: true }), 409, 'PLAN_ALREADY_APPROVED');
  });
});

describe('one draft for the same days', () => {
  it('a new draft removes the older one, also when it replaces an approved plan', async () => {
    const user = await newUser();
    const { old, draft } = await user.withDraft();
    const again = await user.ok('post', '/plans', { replaceApproved: true });
    expect(again.id).not.toBe(draft.id);
    expect(await MealPlanModel.countDocuments({ userId: user.id, status: 'draft' })).toBe(1);
    expect(await user.current()).toMatchObject({ id: old.id, pendingDraft: { id: again.id } });
  });

  it('two at the same moment leave one', async () => {
    const user = await newUser();
    await Promise.all([user.ok('post', '/plans'), user.ok('post', '/plans')]);
    expect(await MealPlanModel.countDocuments({ userId: user.id })).toBe(1);
  });

  it('a draft for other days stays', async () => {
    const user = await newUser();
    const next = await user.ok('post', '/plans', { weekStart: '2026-06-22' });
    await user.ok('post', '/plans');
    expect(await MealPlanModel.exists({ _id: next.id })).toBeTruthy();
  });
});

describe('the grocery total of a draft', () => {
  const preview = (planId: string) => `/plans/${planId}/grocery-preview`;

  it('is the same as the list after approval, also a day later', async () => {
    const user = await newUser({ householdSize: 2 });
    const { draft } = await user.withDraft();
    for (const today of [WEDNESDAY, THURSDAY]) {
      goTo(today);
      const before = await user.ok('get', preview(draft.id));
      expect(before).toMatchObject({ planId: draft.id, firstDay: today, householdSize: 2 });
      expect(before.totalCostInr).toBeGreaterThan(0);
      if (today === WEDNESDAY) continue;
      await user.approve(draft.id);
      const { totalCostInr, hasEstimates, unpricedCount } = await user.grocery(draft.id);
      expect(before).toMatchObject({ totalCostInr, hasEstimates, unpricedCount });
    }
  });

  it('leaves out what is at home, and changes when that changes', async () => {
    const user = await newUser();
    const { old, draft } = await user.withDraft();
    const before = await user.ok('get', preview(draft.id));
    const recipeIds = draft.days.flatMap((d: Json) => d.meals).map((m: Json) => m.recipeId).filter(Boolean);
    const foodIds = new Set((await RecipeModel.find({ _id: { $in: recipeIds } }).lean()).flatMap((r) => r.ingredients.map((i) => i.foodId.toString())));
    await user.ok('put', '/pantry', { items: [...foodIds].map((foodId) => ({ foodId, grams: 50_000 })) });
    const after = await user.ok('get', preview(draft.id));
    expect(after.totalCostInr).toBeLessThan(before.totalCostInr);
    await user.approve(draft.id);
    expect((await user.grocery(draft.id)).totalCostInr).toBe(after.totalCostInr);
    expect(old.status).toBe('approved');
  });

  it('saves nothing: the old plan and its list stay', async () => {
    const user = await newUser();
    const { old, draft } = await user.withDraft();
    const list = await user.grocery(old.id);
    const saved = await MealPlanModel.find({ userId: user.id }).sort({ _id: 1 }).lean();
    const eaten = await history(user.id);
    goTo(THURSDAY);
    await user.ok('get', preview(draft.id));
    expect(await MealPlanModel.find({ userId: user.id }).sort({ _id: 1 }).lean()).toEqual(saved);
    expect(await history(user.id)).toEqual(eaten);
    expect(await user.grocery(old.id)).toEqual(list);
  });

  it('is only for your own draft', async () => {
    const user = await newUser();
    const { old, draft } = await user.withDraft();
    const other = await newUser();
    expectError(await other.call('get', preview(draft.id)), 404, 'NOT_FOUND');
    expectError(await user.call('get', preview(old.id)), 409, 'PLAN_APPROVED');
    expectError(await user.call('get', preview('nope')), 400, 'INVALID_ID');
    expect((await request(app).get(`/api/v1${preview(draft.id)}`)).status).toBe(401);
    await ProfileModel.updateOne({ userId: user.id }, { healthEligible: false });
    expectError(await user.call('get', preview(draft.id)), 403, 'NOT_ELIGIBLE');
  });
});

describe('approving the new plan', () => {
  it('switches the plan and the grocery list together', async () => {
    const user = await newUser();
    const { old, draft } = await user.withDraft();
    await user.approve(draft.id);
    const now = await user.current();
    expect(now).toMatchObject({ id: draft.id, status: 'approved' });
    expect(now).not.toHaveProperty('pendingDraft');
    expect((await user.grocery(draft.id)).planId).toBe(draft.id);
    // The old one is over: no list, no second approval
    expectError(await user.call('get', `/plans/${old.id}/grocery-list`), 409, 'PLAN_REPLACED');
    expectError(await user.call('post', `/plans/${old.id}/approve`), 409, 'PLAN_REPLACED');
    expect((await user.current()).id).toBe(draft.id);
  });

  it('a failure while saving leaves the old plan and list as they were', async () => {
    const user = await newUser();
    const { old, draft } = await user.withDraft();
    const list = await user.grocery(old.id);
    vi.spyOn(MealPlanModel.prototype, 'save').mockRejectedValueOnce(new Error('database down'));
    expect((await user.call('post', `/plans/${draft.id}/approve`)).status).toBe(500);
    expect(await user.current()).toEqual(old);
    expect(await user.grocery(old.id)).toEqual(list);
  });

  it('a failure after saving leaves the new plan active, and a second call finishes the history', async () => {
    const user = await newUser();
    const { old, draft } = await user.withDraft();
    vi.spyOn(MealHistoryModel, 'bulkWrite').mockRejectedValueOnce(new Error('database down'));
    expect((await user.call('post', `/plans/${draft.id}/approve`)).status).toBe(500);
    expect((await user.current()).id).toBe(draft.id);
    expect((await user.grocery(draft.id)).items.length).toBeGreaterThan(0);
    await user.approve(draft.id);
    expect(await MealHistoryModel.countDocuments({ planId: draft.id })).toBeGreaterThan(20);
    expect(await MealHistoryModel.countDocuments({ planId: old.id, date: { $gt: day(WEDNESDAY) } })).toBe(0);
    expect(await MealHistoryModel.countDocuments({ planId: old.id, date: day(WEDNESDAY) })).toBeGreaterThan(2); // today stays
  });

  it('two drafts can never both take over from the same plan', async () => {
    const user = await newUser();
    const { old, draft } = await user.withDraft();
    const first = (await MealPlanModel.findById(draft.id).lean())!;
    const _id = new Types.ObjectId();
    // The target numbers open only for their own plan, so the copy gets its own.
    const twin = await MealPlanModel.create({ ...first, _id, builtWith: sealBuiltWith({ _id, userId: first.userId }, openBuiltWith(first)!) });
    const responses = await Promise.all([draft.id, twin.id].map((id) => user.call('post', `/plans/${id}/approve`)));
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await MealPlanModel.countDocuments({ status: 'approved', replaces: old.id })).toBe(1);
  });

  it('today and the days that are over stay in the history as they were', async () => {
    const user = await newUser();
    const { old, draft } = await user.withDraft();
    const eaten = (await history(user.id)).filter((row) => row.date <= day(WEDNESDAY));
    expect(eaten.length).toBeGreaterThan(4);
    await user.approve(draft.id);
    const rows = await history(user.id);
    expect(rows.filter((row) => row.date <= day(WEDNESDAY))).toEqual(eaten);
    expect(rows.filter((row) => row.date > day(WEDNESDAY)).every((row) => row.planId.toString() === draft.id)).toBe(true);
    const kept = (await MealPlanModel.findById(old.id).lean())!;
    expect(kept.days.map((d) => d.meals.map((m) => m.name))).toEqual(old.days.map((d: Json) => d.meals.map((m: Json) => m.name)));
  });

  it('approved a day later: today keeps the old meals, and only what is left of today is on the new list', async () => {
    const user = await newUser();
    const { old, draft } = await user.withDraft();
    const eaten = (await history(user.id)).filter((row) => row.date <= day(THURSDAY));
    goTo(THURSDAY);
    const approved = await user.approve(draft.id);
    const oldThursday = old.days.find((d: Json) => d.date === THURSDAY);
    expect(approved.days[0].meals).toEqual(oldThursday.meals);
    expect(approved.days.slice(1).map((d: Json) => d.meals)).toEqual(draft.days.slice(1).map((d: Json) => d.meals));
    expect((await history(user.id)).filter((row) => row.date <= day(THURSDAY))).toEqual(eaten);

    // It is 11:30 in India: the list has today's lunch, snack and dinner, and the 6 days after that
    const saved = (await MealPlanModel.findById(draft.id).lean())!;
    const cost = approved.days.reduce((sum: number, d: Json) => sum + d.totals.costInr, 0);
    expect(approved.summary.estimatedGroceryCostInr).toBe(Math.round(cost));
    const recipes = new Map((await RecipeModel.find().lean()).map((r) => [r._id.toString(), r]));
    const ediblePart = new Map((await FoodModel.find().lean()).map((f) => [f._id.toString(), f.ediblePart ?? 1])); // a fruit is bought with its peel
    const grams = new Map<string, number>();
    const toCome = [...approved.days[0].meals.filter((m: Json) => m.slot !== 'breakfast'), ...approved.days.slice(1).flatMap((d: Json) => d.meals)];
    for (const m of toCome.filter((x: Json) => x.kind === 'recipe')) {
      for (const i of recipes.get(m.recipeId)!.ingredients) grams.set(i.foodId.toString(), (grams.get(i.foodId.toString()) ?? 0) + (i.rawGrams * m.portion) / ediblePart.get(i.foodId.toString())!);
    }
    const inSides = new Set(approved.days.flatMap((d: Json) => d.meals).filter((m: Json) => m.kind === 'side').map((m: Json) => m.foodId));
    for (const need of saved.grocery!.needs.filter((n) => !inSides.has(n.foodId.toString()))) {
      expect(need.rawGrams, need.name).toBeCloseTo(grams.get(need.foodId.toString()) ?? 0, 0);
    }
  });

  it('keeps what the user has at home, where the food is the same', async () => {
    const user = await newUser();
    const { old, draft } = await user.withDraft();
    const draftFoods = new Set<string>();
    const ids = draft.days.flatMap((d: Json) => d.meals).filter((m: Json) => m.kind === 'recipe').map((m: Json) => m.recipeId);
    for (const r of await RecipeModel.find({ _id: { $in: ids } }).lean()) for (const i of r.ingredients) draftFoods.add(i.foodId.toString());
    const items = (await user.grocery(old.id)).items;
    const same = items.find((line: Json) => draftFoods.has(line.foodId));
    const onlyOld = items.find((line: Json) => !draftFoods.has(line.foodId));
    const pantry = [same, onlyOld].filter(Boolean).map((line: Json) => ({ foodId: line.foodId, grams: 5000 }));
    await user.ok('put', '/pantry', { items: pantry });

    await user.approve(draft.id);
    const line = (await user.grocery(draft.id)).items.find((x: Json) => x.foodId === same.foodId);
    expect(line).toMatchObject({ pantryGrams: 5000, toBuyGrams: 0 });
    expect((await user.ok('get', '/pantry')).items).toHaveLength(pantry.length);
  });

  it('works again for the next change', async () => {
    const user = await newUser();
    const { draft } = await user.withDraft();
    await user.approve(draft.id);
    const third = await user.ok('post', '/plans', { replaceApproved: true });
    await user.approve(third.id);
    expect((await user.current()).id).toBe(third.id);
    expect(await MealHistoryModel.countDocuments({ planId: draft.id })).toBe(0);
  });

  it('refuses a draft that breaks a new allergy, and the old plan stays', async () => {
    const user = await newUser();
    const { old, draft } = await user.withDraft();
    await ProfileModel.updateOne({ userId: user.id }, { allergens: ['gluten', 'milk', 'peanut'] });
    expectError(await user.call('post', `/plans/${draft.id}/approve`), 409, 'PLAN_OUTDATED');
    expect((await user.current()).id).toBe(old.id);
  });
});

describe('groceries already ordered', () => {
  const order = (userId: string, planId: string, status: string) =>
    InstamartOrderModel.create({
      userId, planId, previewId: new Types.ObjectId(), status: status as 'placed', payment: 'cash', startedAt: clock, holdUntil: clock,
      expiresAt: new Date('2027-01-01'),
    });

  it.each([['placed', 'placed'], ['unknown', 'open'], ['awaiting_payment', 'open'], ['failed', undefined], ['cancelled', undefined]])(
    'an order that is "%s" is shown as %s',
    async (status, shown) => {
      const user = await newUser();
      const plan = await user.ok('post', '/plans');
      await user.approve(plan.id);
      await order(user.id, plan.id, status);
      expect((await user.current()).groceryOrder).toBe(shown);
    },
  );

  it('does not block a new plan', async () => {
    const user = await newUser();
    const plan = await user.ok('post', '/plans');
    await user.approve(plan.id);
    await order(user.id, plan.id, 'placed');
    expect((await user.call('post', '/plans', { replaceApproved: true })).status).toBe(201);
  });
});

describe('a cheaper plan', () => {
  it('costs less, and keeps the diet, the allergies and the targets', async () => {
    const user = await newUser({ allergens: ['peanut'] });
    const total = async (planId: string) => (await user.ok('get', `/plans/${planId}/grocery-preview`)).totalCostInr;
    const first = await user.ok('post', '/plans');
    const before = await total(first.id);
    const cheaper = await user.ok('post', '/plans', { cheaper: true });
    // Cheaper means the grocery list the user pays for: full packs
    expect(await total(cheaper.id)).toBeLessThan(before);
    expect(cheaper.builtWith).toEqual(first.builtWith);
    const failing = (plan: Json) => plan.days.filter((d: Json) => !d.checkPassed).length;
    expect(failing(cheaper)).toBeLessThanOrEqual(failing(first));
    const ids = cheaper.days.flatMap((d: Json) => d.meals).map((m: Json) => m.recipeId).filter(Boolean);
    for (const r of await RecipeModel.find({ _id: { $in: ids } }).lean()) {
      expect(['veg', 'vegan']).toContain(r.computed.dietType);
      expect(r.computed.allergens).not.toContain('peanut');
    }
  });

  it('says so when nothing is cheaper, and keeps the plan', async () => {
    const user = await newUser();
    const plan = await user.ok('post', '/plans');
    // Everything is at home already, so the list costs Rs 0 and no plan can cost less
    await PantryModel.create({ userId: user.id, items: (await FoodModel.find().lean()).map((f) => ({ foodId: f._id, grams: 90_000 })) });
    expectError(await user.call('post', '/plans', { cheaper: true }), 409, 'NO_CHEAPER_PLAN');
    expect((await user.current()).id).toBe(plan.id);
  });
});
