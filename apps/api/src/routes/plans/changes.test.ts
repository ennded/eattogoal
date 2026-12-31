import { readFile } from 'node:fs/promises';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { CALORIE_FLOOR, currentPlanResponseSchema } from '@eat2goal/shared';
import { createApp } from '../../app.js';
import { FoodModel } from '../../models/Food.js';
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

// Changing one dish of a draft (approved plans: approvedChanges.test.ts) (swap, add, remove, undo), and the day a new plan starts. Made-up users, sample recipes only.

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
/** Only the plan, without what a change answers next to it. */
const planOnly = ({ undoId, groceryPreview, ...plan }: Json): Json => (void [undoId, groceryPreview], plan);
/** Everything about the plan in the database that the user can see or that the planner uses. */
const stored = async (planId: string) => {
  const { days, summary, warnings, swappedAway } = (await MealPlanModel.findById(planId).lean())!;
  return { days, summary, warnings, swappedAway };
};
/** Raw grams to buy of each food in the recipes of these meals, for one person. A fruit is bought with its peel. */
const gramsFor = async (meals: Json[]) => {
  const recipes = new Map((await RecipeModel.find().lean()).map((r) => [r._id.toString(), r]));
  const ediblePart = new Map((await FoodModel.find().lean()).map((f) => [f._id.toString(), f.ediblePart ?? 1]));
  const grams = new Map<string, number>();
  for (const m of meals.filter((x) => x.kind === 'recipe')) {
    for (const i of recipes.get(m.recipeId)!.ingredients) grams.set(i.foodId.toString(), (grams.get(i.foodId.toString()) ?? 0) + (i.rawGrams * m.portion) / ediblePart.get(i.foodId.toString())!);
  }
  return grams;
};
const LUNCH = { date: TUESDAY, slot: 'lunch' };

describe('swap, add, remove and undo', () => {
  it('undo puts back exactly what was there, for every kind of change', async () => {
    const user = await newUser({ householdSize: 2 });
    const plan = await user.ok('post', '/plans');
    const preview = await user.ok('get', `/plans/${plan.id}/grocery-preview`);
    const before = await stored(plan.id);
    const pick = (await user.dishes(plan.id, 'swap', TUESDAY, 'lunch')).dishes[3];
    const extra = (await user.dishes(plan.id, 'add', TUESDAY, 'lunch')).dishes[0];
    for (const [path, body] of [['swap', LUNCH], ['swap', { ...LUNCH, recipeId: pick.recipeId }], ['dishes', { ...LUNCH, recipeId: extra.recipeId }]] as const) {
      const changed = await user.ok('post', `/plans/${plan.id}/${path}`, body);
      expect(await stored(plan.id)).not.toEqual(before);
      const undone = await user.ok('post', `/plans/${plan.id}/undo`, { undoId: changed.undoId });
      expect(await stored(plan.id)).toEqual(before);
      expect(planOnly(undone)).toEqual(plan);
      expect(undone.groceryPreview).toEqual(preview);
      expect(await user.current()).toEqual(plan);
    }
    // Remove, and undo of a remove
    const added = await user.ok('post', `/plans/${plan.id}/dishes`, { ...LUNCH, recipeId: extra.recipeId });
    const withDish = await stored(plan.id);
    const removed = await user.ok('post', `/plans/${plan.id}/dishes/remove`, { ...LUNCH, recipeId: extra.recipeId });
    expect(planOnly(removed)).toEqual(plan);
    await user.ok('post', `/plans/${plan.id}/undo`, { undoId: removed.undoId });
    expect(await stored(plan.id)).toEqual(withDish);
    expect(await user.current()).toEqual(planOnly(added));
  });

  it('only the last change can be undone, once, and not after approving', async () => {
    const user = await newUser();
    const plan = await user.ok('post', '/plans');
    const undo = (undoId: string) => user.call('post', `/plans/${plan.id}/undo`, { undoId });
    const first = await user.ok('post', `/plans/${plan.id}/swap`, LUNCH);
    const second = await user.ok('post', `/plans/${plan.id}/swap`, { date: WEDNESDAY, slot: 'dinner' });
    expectError(await undo(first.undoId), 409, 'UNDO_GONE');
    expect((await undo(second.undoId)).status).toBe(200);
    expectError(await undo(second.undoId), 409, 'UNDO_GONE');
    const third = await user.ok('post', `/plans/${plan.id}/swap`, LUNCH);
    const other = await newUser();
    expectError(await other.call('post', `/plans/${plan.id}/undo`, { undoId: third.undoId }), 404, 'NOT_FOUND');
    await user.approve(plan.id);
    expectError(await undo(third.undoId), 409, 'UNDO_GONE');
  });

  it('swap again always offers a new dish, also after Undo', async () => {
    const user = await newUser();
    const plan = await user.ok('post', '/plans');
    const seen = [mainOf(plan, TUESDAY, 'lunch').recipeId];
    const undone = await user.ok('post', `/plans/${plan.id}/swap`, LUNCH);
    seen.push(mainOf(undone, TUESDAY, 'lunch').recipeId);
    await user.ok('post', `/plans/${plan.id}/undo`, { undoId: undone.undoId });
    for (let i = 0; i < 4; i++) seen.push(mainOf(await user.ok('post', `/plans/${plan.id}/swap`, LUNCH), TUESDAY, 'lunch').recipeId);
    expect(new Set(seen).size, seen.join()).toBe(seen.length);
  });

  it('the list shows the day before and after, and choosing a dish gives exactly those numbers', async () => {
    const user = await newUser();
    const plan = await user.ok('post', '/plans');
    const day = plan.days.find((d: Json) => d.date === TUESDAY);
    for (const [change, path] of [['swap', 'swap'], ['add', 'dishes']] as const) {
      const list = await user.dishes(plan.id, change, TUESDAY, 'lunch');
      expect(list.before).toEqual(day.totals);
      expect(list.dishes.length).toBeGreaterThan(5);
      expect(list.dishes.every((d: Json) => !d.blocked)).toBe(true);
      const dish = list.dishes[2];
      const after = await user.ok('post', `/plans/${plan.id}/${path}`, { ...LUNCH, recipeId: dish.recipeId });
      expect(after.days.find((d: Json) => d.date === TUESDAY).totals).toEqual(dish.after);
      const cost = after.days.reduce((sum: number, d: Json) => sum + d.totals.costInr, 0);
      expect(after.summary.estimatedGroceryCostInr).toBe(Math.round(cost));
      await user.ok('post', `/plans/${plan.id}/undo`, { undoId: after.undoId });
    }
    expect(await user.current()).toEqual(plan); // looking saves nothing
  });

  it('an added dish is in the grocery total before and after approval, in the history, and in the list', async () => {
    const user = await newUser();
    const plan = await user.ok('post', '/plans');
    const { dishes } = await user.dishes(plan.id, 'add', TUESDAY, 'breakfast', 'paneer');
    const dish = dishes.find((d: Json) => !d.blocked);
    const before = await user.ok('get', `/plans/${plan.id}/grocery-preview`);
    const added = await user.ok('post', `/plans/${plan.id}/dishes`, { date: TUESDAY, slot: 'breakfast', recipeId: dish.recipeId });
    expect(slotOf(added, TUESDAY, 'breakfast').at(-1)).toMatchObject({ recipeId: dish.recipeId, isAdded: true, portion: 1 });
    // The packs of the week may already cover it, so the total can stay the same. The grams never do.
    expect(added.groceryPreview.totalCostInr).toBeGreaterThanOrEqual(before.totalCostInr);
    await user.approve(plan.id);
    const list = await user.ok('get', `/plans/${plan.id}/grocery-list`);
    expect(list.totalCostInr).toBe(added.groceryPreview.totalCostInr);
    const usedBefore = await gramsFor(plan.days.flatMap((d: Json) => d.meals));
    for (const i of (await RecipeModel.findById(dish.recipeId))!.ingredients) {
      const id = i.foodId.toString();
      expect(list.items.find((x: Json) => x.foodId === id).neededGrams).toBeGreaterThanOrEqual((usedBefore.get(id) ?? 0) + i.rawGrams - 0.2);
    }
    expect(await MealHistoryModel.exists({ userId: user.id, slot: 'breakfast', recipeId: dish.recipeId, date: new Date(TUESDAY) })).toBeTruthy();
    expectError(await user.call('post', `/plans/${plan.id}/dishes`, { date: MONDAY, slot: 'lunch', recipeId: dish.recipeId }), 409, 'DAY_LOCKED');
  });

  it('an allergy or diet conflict is always blocked, also when the app sends it anyway', async () => {
    const user = await newUser({ allergens: ['milk'] });
    const plan = await user.ok('post', '/plans');
    const milk = (await RecipeModel.findOne({ 'computed.allergens': 'milk', 'computed.dietType': 'veg', mealTypes: 'lunch', hidden: { $ne: true } }))!;
    const meat = (await RecipeModel.findOne({ 'computed.dietType': 'nonveg', 'computed.allergens': { $ne: 'milk' }, mealTypes: 'lunch', hidden: { $ne: true } }))!;
    for (const recipe of [milk, meat]) {
      for (const path of ['swap', 'dishes']) {
        expectError(await user.call('post', `/plans/${plan.id}/${path}`, { ...LUNCH, recipeId: recipe.id }), 409, 'DISH_BLOCKED');
      }
      const found = (await user.dishes(plan.id, 'add', TUESDAY, 'lunch', recipe.name.split(' (')[0])).dishes.find((d: Json) => d.recipeId === recipe.id);
      expect(found.blocked).toEqual(recipe === milk ? { reason: 'allergen', allergens: ['milk'] } : { reason: 'diet' });
    }
    expect(await user.current()).toEqual(plan);
  });

  it('a dish that goes against the goal has a warning and is allowed', async () => {
    const user = await newUser();
    const plan = await user.ok('post', '/plans');
    const all = (await user.dishes(plan.id, 'add', TUESDAY, 'lunch', 'a')).dishes;
    const heavy = all.find((d: Json) => !d.blocked && d.misses.some((m: Json) => m.rule === 'calories' && m.direction === 'high'));
    expect(heavy).toBeTruthy();
    const after = await user.ok('post', `/plans/${plan.id}/dishes`, { ...LUNCH, recipeId: heavy.recipeId });
    expect(after.days.find((d: Json) => d.date === TUESDAY)).toMatchObject({ checkPassed: false });
  });

  it('one-tap swaps never put a day below the lowest safe calories', async () => {
    const low = CALORIE_FLOOR.female;
    const user = await newUser({ mainGoal: 'lose', targets: { ...TARGETS, calories: low, protein: 55, fat: 35, carbs: 160 } });
    const plan = await user.ok('post', '/plans');
    let swaps = 0;
    for (const { date } of plan.days) {
      for (const slot of ['lunch', 'snack']) {
        const response = await user.call('post', `/plans/${plan.id}/swap`, { date, slot });
        if (response.status !== 200) { expectError(response, 409, 'NO_ALTERNATIVE'); continue; }
        swaps++;
        expect(response.body.days.find((d: Json) => d.date === date).totals.kcal).toBeGreaterThanOrEqual(low);
      }
    }
    expect(swaps).toBeGreaterThan(5);
  });

  it('if saving fails, the old dish stays', async () => {
    const user = await newUser();
    const plan = await user.ok('post', '/plans');
    vi.spyOn(MealPlanModel.prototype, 'save').mockRejectedValueOnce(new Error('database down'));
    expect((await user.call('post', `/plans/${plan.id}/swap`, LUNCH)).status).toBe(500);
    expect(await user.current()).toEqual(plan);
  });

  it('Undo never brings back a dish that is not safe any more', async () => {
    const user = await newUser();
    const plan = await user.ok('post', '/plans');
    // Any dish that is not in this lunch yet: weeks are random.
    const other = (await user.dishes(plan.id, 'swap', LUNCH.date, LUNCH.slot)).dishes[0];
    await user.ok('post', `/plans/${plan.id}/swap`, { ...LUNCH, recipeId: other.recipeId });
    const away = await user.ok('post', `/plans/${plan.id}/swap`, LUNCH);
    await user.ok('post', `/recipes/${other.recipeId}/feedback`, { rating: 'never' });
    const undo = await user.call('post', `/plans/${plan.id}/undo`, { undoId: away.undoId });
    expectError(undo, 409, 'UNDO_NOT_SAFE');
    expect(await user.current()).toEqual(planOnly(away));
  });

  it('older plans without the new fields still open, change and approve', async () => {
    const user = await newUser();
    const plan = await user.ok('post', '/plans');
    await MealPlanModel.collection.updateOne({ userId: (await MealPlanModel.findById(plan.id))!.userId }, { $unset: { builtWith: 1, passedOver: 1, lastChange: 1 } });
    expect(currentPlanResponseSchema.parse(await user.current()).id).toBe(plan.id);
    const swapped = await user.ok('post', `/plans/${plan.id}/swap`, LUNCH);
    await user.ok('post', `/plans/${plan.id}/undo`, { undoId: swapped.undoId });
    expect((await user.approve(plan.id)).status).toBe('approved');
  });
});

describe('the day a new plan starts', () => {
  /** The recipe foods of the list are exactly these meals. Side foods have their own grams, so they are left out. */
  const expectListFor = async (list: Json, meals: Json[]) => {
    const sides = new Set(meals.filter((m) => m.kind === 'side').map((m) => m.foodId));
    const grams = await gramsFor(meals);
    for (const [foodId, need] of grams) {
      if (!sides.has(foodId)) expect(list.items.find((i: Json) => i.foodId === foodId)?.neededGrams ?? 0, foodId).toBeCloseTo(need, 0);
    }
    for (const item of list.items) expect(grams.has(item.foodId) || sides.has(item.foodId), item.name).toBe(true);
  };

  it('a first plan starts today, and so does a new one for a plan that was never approved', async () => {
    const user = await newUser();
    expect((await user.ok('post', '/plans')).weekStart).toBe(MONDAY);
    goTo(TUESDAY);
    expect((await user.ok('post', '/plans')).weekStart).toBe(TUESDAY);
  });

  it('in place of an approved plan it starts tomorrow: today stays on screen, in the history and on the grocery list', async () => {
    const user = await newUser();
    const old = await user.ok('post', '/plans');
    await user.approve(old.id);
    goTo(TUESDAY);
    const today = old.days.find((d: Json) => d.date === TUESDAY);
    const draft = await user.ok('post', '/plans', { replaceApproved: true });
    expect(draft.weekStart).toBe(WEDNESDAY);
    expectError(await user.call('post', '/plans', { replaceApproved: true, weekStart: TUESDAY }), 400, 'INVALID_WEEK_START');

    const preview = await user.ok('get', `/plans/${draft.id}/grocery-preview`);
    expect(preview).toMatchObject({ firstDay: TUESDAY, restOfDay: TUESDAY });
    await user.approve(draft.id);
    const now = await user.current();
    expect(now).toMatchObject({ id: draft.id, status: 'approved', today });
    const list = await user.ok('get', `/plans/${draft.id}/grocery-list`);
    expect(list).toMatchObject({ restOfDay: TUESDAY, totalCostInr: preview.totalCostInr });
    await expectListFor(list, [...today.meals.filter((m: Json) => m.slot !== 'breakfast'), ...draft.days.flatMap((d: Json) => d.meals)]);
    const rows = await MealHistoryModel.find({ userId: user.id, date: new Date(TUESDAY) }).lean();
    expect(rows.map((r) => r.recipeId.toString()).sort()).toEqual(today.meals.filter((m: Json) => m.kind === 'recipe').map((m: Json) => m.recipeId).sort());

    // Tomorrow the new plan has its own day
    goTo(WEDNESDAY);
    expect(await user.current()).not.toHaveProperty('today');
  });

  it('late in the evening nothing of today is left to buy', async () => {
    const user = await newUser();
    const old = await user.ok('post', '/plans');
    await user.approve(old.id);
    goTo(TUESDAY, '14:00'); // 19:30 in India: only dinner is left
    const draft = await user.ok('post', '/plans', { replaceApproved: true });
    await user.approve(draft.id);
    const dinner = old.days.find((d: Json) => d.date === TUESDAY).meals.filter((m: Json) => m.slot === 'dinner');
    await expectListFor(await user.ok('get', `/plans/${draft.id}/grocery-list`), [...dinner, ...draft.days.flatMap((d: Json) => d.meals)]);
  });

  it('a new plan twice on the same day: today still comes from the plan that covers it', async () => {
    const user = await newUser();
    const old = await user.ok('post', '/plans');
    await user.approve(old.id);
    for (let i = 0; i < 2; i++) {
      const draft = await user.ok('post', '/plans', { replaceApproved: true });
      expect(draft.weekStart).toBe(TUESDAY);
      await user.approve(draft.id);
      expect(await user.current()).toMatchObject({ id: draft.id, today: { date: MONDAY, meals: old.days[0].meals } });
    }
    expect(await MealHistoryModel.countDocuments({ userId: user.id, date: new Date(MONDAY) })).toBeGreaterThan(2);
  });

  it('on the last day of a plan, the next one waits as a draft for tomorrow', async () => {
    const user = await newUser();
    const old = await user.ok('post', '/plans');
    await user.approve(old.id);
    goTo('2026-06-21');
    const draft = await user.ok('post', '/plans', { replaceApproved: true });
    expect(draft.weekStart).toBe('2026-06-22');
    expect(await user.current()).toMatchObject({ id: old.id, pendingDraft: { id: draft.id } });
    await user.approve(draft.id);
    expect(await user.current()).toMatchObject({ id: draft.id, today: { date: '2026-06-21' } });
  });

  it('a draft that is approved late keeps today too: that day cannot be changed in the draft', async () => {
    const user = await newUser();
    const old = await user.ok('post', '/plans');
    await user.approve(old.id);
    const draft = await user.ok('post', '/plans', { replaceApproved: true });
    goTo(WEDNESDAY);
    const shown = (await user.current()).pendingDraft;
    for (const date of [TUESDAY, WEDNESDAY]) expect(slotOf(shown, date, 'dinner')).toEqual(slotOf(old, date, 'dinner'));
    expectError(await user.call('post', `/plans/${draft.id}/swap`, { date: WEDNESDAY, slot: 'lunch' }), 409, 'DAY_LOCKED');
    const changed = await user.ok('post', `/plans/${draft.id}/swap`, { date: '2026-06-18', slot: 'lunch' });
    expect(slotOf(changed, WEDNESDAY, 'dinner')).toEqual(slotOf(old, WEDNESDAY, 'dinner'));
    expect((await user.approve(draft.id)).days).toEqual(changed.days);
  });

  it('an unsafe dish today has the red warning, is not on the new list, and does not block the new plan', async () => {
    const user = await newUser();
    const old = await user.ok('post', '/plans');
    // Put a dish with milk on today's dinner, so the new allergy hits it (weeks are random: it may be there already)
    const milk = (await RecipeModel.findOne({ 'computed.allergens': 'milk', 'computed.dietType': 'veg', mealTypes: 'dinner', hidden: { $ne: true } }))!;
    if (mainOf(old, MONDAY, 'dinner').recipeId !== milk.id) await user.ok('post', `/plans/${old.id}/swap`, { date: MONDAY, slot: 'dinner', recipeId: milk.id });
    await user.approve(old.id);
    await ProfileModel.updateOne({ userId: user.id }, { allergens: ['milk'] });
    const draft = await user.ok('post', '/plans', { replaceApproved: true });
    await user.approve(draft.id);
    const { today } = await user.current();
    expect(today.meals.find((m: Json) => m.recipeId === milk.id).allergyAlert).toEqual(['milk']);
    const dairy = await FoodModel.find({ allergens: 'milk' }).lean();
    const list = await user.ok('get', `/plans/${draft.id}/grocery-list`);
    expect(list.items.filter((i: Json) => dairy.some((f) => f._id.toString() === i.foodId))).toEqual([]);
  });

  it("today's dish that was retired since is still on the list", async () => {
    const user = await newUser();
    const old = await user.ok('post', '/plans');
    await user.approve(old.id);
    const dinner = mainOf(old, MONDAY, 'dinner');
    await RecipeModel.updateOne({ _id: dinner.recipeId }, { status: 'retired' });
    try {
      const draft = await user.ok('post', '/plans', { replaceApproved: true });
      await user.approve(draft.id);
      const today = old.days[0].meals.filter((m: Json) => m.slot !== 'breakfast');
      await expectListFor(await user.ok('get', `/plans/${draft.id}/grocery-list`), [...today, ...draft.days.flatMap((d: Json) => d.meals)]);
    } finally {
      await RecipeModel.updateOne({ _id: dinner.recipeId }, { status: 'approved' });
    }
  });
});
