import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import { MealPlanModel } from './MealPlan.js';
import { MealHistoryModel } from './MealHistory.js';
import { RecipeFeedbackModel } from './RecipeFeedback.js';
import { ProfileModel } from './Profile.js';
import { clearMongoCollections, startMongoMemory, stopMongoMemory } from '../test/mongoMemory.js';

beforeAll(async () => {
  await startMongoMemory();
  await Promise.all([MealPlanModel.init(), MealHistoryModel.init(), RecipeFeedbackModel.init(), ProfileModel.init()]);
}, 300_000);
afterEach(clearMongoCollections);
afterAll(stopMongoMemory);

// Test inputs are loosely typed on purpose (to try bad values), so they go through these helpers.
const createPlan = (input: unknown) => MealPlanModel.create(input as never);
const createFeedback = (input: unknown) => RecipeFeedbackModel.create(input as never);
const createHistory = (input: unknown) => MealHistoryModel.create(input as never);
const createProfile = (input: unknown) => ProfileModel.create(input as never);

const DAY_MS = 24 * 60 * 60 * 1000;
const MONDAY = new Date('2026-06-15T00:00:00.000Z');
const id = () => new Types.ObjectId();

async function indexKeys(model: { collection: unknown }) {
  const collection = model.collection as { indexes(): Promise<Array<{ key: Record<string, number> }>> };
  return (await collection.indexes()).map((index) => JSON.stringify(index.key));
}

const totals = { kcal: 1900, protein: 100, carbs: 250, fat: 55, costInr: 90 };

function recipeMeal(overrides: Record<string, unknown> = {}) {
  return {
    slot: 'lunch',
    kind: 'recipe',
    recipeId: id(),
    name: 'Dal Tadka with Rice',
    portion: 1,
    homeMeasure: '1 plate',
    kcal: 600,
    protein: 25,
    carbs: 90,
    fat: 12,
    costInr: 36.4,
    isNewRecipe: false,
    isTreat: false,
    isPinned: false,
    ...overrides,
  };
}

function plan(overrides: Record<string, unknown> = {}) {
  return {
    userId: id(),
    weekStart: MONDAY,
    seed: 12345,
    summary: {
      averages: { ...totals, treatKcal: 0 },
      estimatedGroceryCostInr: 630,
      newMealCount: 0,
      treatCount: 0,
    },
    days: Array.from({ length: 7 }, (_, i) => ({
      date: new Date(MONDAY.getTime() + i * DAY_MS),
      weekday: i,
      meals: [recipeMeal()],
      totals,
      treatKcal: 0,
      proteinMet: true,
      checkPassed: true,
    })),
    ...overrides,
  };
}

describe('MealPlan', () => {
  it('saves a plan of 7 days, as a draft by default', async () => {
    const saved = await createPlan(plan());
    expect(saved.status).toBe('draft');
    expect(saved.days).toHaveLength(7);
    expect(saved.warnings).toEqual([]);
    expect(saved.swappedAway).toEqual([]);
    expect(saved.createdAt).toBeInstanceOf(Date);
    expect(saved.days[0]?.meals[0]?.kind).toBe('recipe');
  });

  it.each(['userId', 'weekStart', 'seed', 'summary.estimatedGroceryCostInr'])('needs %s', async (path) => {
    const input = plan() as Record<string, unknown>;
    if (path.includes('.')) {
      input['summary'] = { ...(input['summary'] as object), estimatedGroceryCostInr: undefined };
    } else {
      delete input[path];
    }
    await expect(createPlan(input)).rejects.toThrow();
  });

  it.each([0, 6, 8])('rejects %s days', async (count) => {
    const base = plan();
    const days = Array.from({ length: count }, (_, i) => ({ ...base.days[0]!, date: new Date(MONDAY.getTime() + i * DAY_MS), weekday: i % 7 }));
    await expect(createPlan({ ...base, days })).rejects.toThrow(/exactly 7 days/);
  });

  it('rejects a weekStart that is not UTC midnight', async () => {
    const shifted = new Date(MONDAY.getTime() + 3_600_000);
    await expect(createPlan(plan({ weekStart: shifted }))).rejects.toThrow(/UTC midnight/);
  });

  it('rejects days that do not follow weekStart one by one', async () => {
    const base = plan();
    const days = base.days.map((d, i) => (i === 3 ? { ...d, date: new Date(MONDAY.getTime() + 9 * DAY_MS) } : d));
    await expect(createPlan({ ...base, days })).rejects.toThrow(/follow weekStart/);
  });

  it('rejects a bad status, weekday and slot', async () => {
    await expect(createPlan(plan({ status: 'final' }))).rejects.toThrow();
    const base = plan();
    await expect(createPlan({ ...base, days: base.days.map((d, i) => (i === 0 ? { ...d, weekday: 7 } : d)) })).rejects.toThrow();
    await expect(
      createPlan({ ...base, days: base.days.map((d, i) => (i === 0 ? { ...d, meals: [recipeMeal({ slot: 'brunch' })] } : d)) }),
    ).rejects.toThrow();
  });

  it('an approved plan needs approvedAt, and a draft cannot have it', async () => {
    await expect(createPlan(plan({ status: 'approved' }))).rejects.toThrow(/approvedAt/);
    await expect(createPlan(plan({ approvedAt: new Date() }))).rejects.toThrow(/no approvedAt/);
    const ok = await createPlan(plan({ status: 'approved', approvedAt: new Date() }));
    expect(ok.status).toBe('approved');
  });

  describe('meal kinds', () => {
    const withMeal = (meal: Record<string, unknown>) => {
      const base = plan();
      return { ...base, days: base.days.map((d, i) => (i === 0 ? { ...d, meals: [meal] } : d)) };
    };

    it('a recipe meal needs a recipeId and no foodId', async () => {
      await expect(createPlan(withMeal(recipeMeal({ recipeId: undefined })))).rejects.toThrow(/needs a recipeId/);
      await expect(createPlan(withMeal(recipeMeal({ foodId: id() })))).rejects.toThrow(/cannot have a foodId/);
      await expect(createPlan(withMeal(recipeMeal({ isTreat: true })))).rejects.toThrow(/not a treat/);
    });
    it('a side meal needs a foodId and no recipeId', async () => {
      const side = recipeMeal({ kind: 'side', slot: 'snack', recipeId: undefined, foodId: id(), name: 'Curd', homeMeasure: '1 katori' });
      expect((await createPlan(withMeal(side))).days[0]?.meals[0]?.kind).toBe('side');
      await expect(createPlan(withMeal({ ...side, foodId: undefined }))).rejects.toThrow(/needs a foodId/);
      await expect(createPlan(withMeal({ ...side, recipeId: id() }))).rejects.toThrow(/cannot have a recipeId/);
      await expect(createPlan(withMeal({ ...side, isTreat: true }))).rejects.toThrow(/not a treat/);
    });
    it('a treat meal has no recipe or food, and is flagged as a treat', async () => {
      const treat = recipeMeal({ kind: 'treat', slot: 'dinner', recipeId: undefined, name: 'Treat meal', homeMeasure: 'Your choice', isTreat: true, protein: 0 });
      expect((await createPlan(withMeal(treat))).days[0]?.meals[0]?.isTreat).toBe(true);
      await expect(createPlan(withMeal({ ...treat, recipeId: id() }))).rejects.toThrow(/no recipe or food/);
      await expect(createPlan(withMeal({ ...treat, foodId: id() }))).rejects.toThrow(/no recipe or food/);
      await expect(createPlan(withMeal({ ...treat, isTreat: false }))).rejects.toThrow(/isTreat true/);
      await expect(createPlan(withMeal({ ...treat, isNewRecipe: true }))).rejects.toThrow(/never new or pinned/);
      await expect(createPlan(withMeal({ ...treat, isPinned: true }))).rejects.toThrow(/never new or pinned/);
    });
    it('rejects an unknown kind', async () => {
      await expect(createPlan(withMeal(recipeMeal({ kind: 'snack' })))).rejects.toThrow();
    });
  });

  it('keeps what was swapped away', async () => {
    const recipeId = id();
    const saved = await createPlan(plan({ swappedAway: [{ date: MONDAY, slot: 'lunch', recipeId }] }));
    expect(saved.swappedAway[0]?.recipeId.toString()).toBe(recipeId.toString());
    await expect(createPlan(plan({ swappedAway: [{ date: MONDAY, slot: 'lunch' }] }))).rejects.toThrow();
  });

  it('has indexes on userId and weekStart (newest first), and on userId and status', async () => {
    const keys = await indexKeys(MealPlanModel);
    expect(keys).toContain('{"userId":1,"weekStart":-1,"createdAt":-1}');
    expect(keys).toContain('{"userId":1,"status":1}');
  });

  it('finds the newest plan of a user and a week with that index', async () => {
    const userId = id();
    const older = await createPlan(plan({ userId, seed: 1 }));
    const newer = await createPlan(plan({ userId, seed: 2 }));
    await createPlan(plan({ userId: id(), seed: 3 }));
    const found = await MealPlanModel.find({ userId, weekStart: MONDAY }).sort({ createdAt: -1 });
    expect(found.map((p) => p.seed)).toEqual([2, 1]);
    expect(found[0]?._id.toString()).toBe(newer._id.toString());
    expect(older.seed).toBe(1);
    const explain = await MealPlanModel.find({ userId, weekStart: MONDAY }).sort({ weekStart: -1, createdAt: -1 }).explain('queryPlanner');
    expect(JSON.stringify(explain)).toContain('IXSCAN');
  });
});

describe('RecipeFeedback', () => {
  const base = () => ({ userId: id(), recipeId: id(), rating: 'dislike' as const });

  it('saves a rating with a createdAt and no updatedAt', async () => {
    const saved = await createFeedback({ ...base(), reason: 'taste' });
    expect(saved.createdAt).toBeInstanceOf(Date);
    expect(saved.toObject()).not.toHaveProperty('updatedAt');
  });
  it.each(['like', 'dislike', 'never'] as const)('accepts %s', async (rating) => {
    expect((await createFeedback({ ...base(), rating })).rating).toBe(rating);
  });
  it('rejects a bad rating, a bad reason, and missing ids', async () => {
    await expect(createFeedback({ ...base(), rating: 'love' })).rejects.toThrow();
    await expect(createFeedback({ ...base(), reason: 'boring' })).rejects.toThrow();
    await expect(createFeedback({ rating: 'like', recipeId: id() })).rejects.toThrow();
    await expect(createFeedback({ rating: 'like', userId: id() })).rejects.toThrow();
  });
  it('a reason is optional', async () => {
    const saved = await createFeedback({ ...base(), rating: 'like' });
    expect(saved.reason).toBeUndefined();
  });
  it('reason "ingredient" needs an ingredientId, and the other reasons cannot have one', async () => {
    await expect(createFeedback({ ...base(), reason: 'ingredient' })).rejects.toThrow(/needs an ingredientId/);
    const ok = await createFeedback({ ...base(), reason: 'ingredient', ingredientId: id() });
    expect(ok.ingredientId).toBeDefined();
    await expect(createFeedback({ ...base(), reason: 'taste', ingredientId: id() })).rejects.toThrow(/only allowed/);
    await expect(createFeedback({ ...base(), ingredientId: id() })).rejects.toThrow(/only allowed/);
  });
  it('keeps every row, and the newest row of a recipe is found first', async () => {
    const userId = id();
    const recipeId = id();
    await createFeedback({ userId, recipeId, rating: 'dislike', createdAt: new Date('2026-05-01') });
    await createFeedback({ userId, recipeId, rating: 'like', createdAt: new Date('2026-06-01') });
    const rows = await RecipeFeedbackModel.find({ userId, recipeId }).sort({ createdAt: -1 });
    expect(rows.map((r) => r.rating)).toEqual(['like', 'dislike']);
  });
  it('has the indexes on userId', async () => {
    const keys = await indexKeys(RecipeFeedbackModel);
    expect(keys).toContain('{"userId":1,"recipeId":1,"createdAt":-1}');
    expect(keys).toContain('{"userId":1,"createdAt":-1}');
  });
});

describe('MealHistory', () => {
  const row = (overrides: Record<string, unknown> = {}) => ({
    userId: id(),
    planId: id(),
    date: MONDAY,
    slot: 'lunch',
    recipeId: id(),
    portion: 1.5,
    ...overrides,
  });

  it('saves a row', async () => {
    const saved = await createHistory(row());
    expect(saved.portion).toBe(1.5);
  });
  it('needs every field and a real slot', async () => {
    for (const key of ['userId', 'planId', 'date', 'slot', 'recipeId', 'portion']) {
      const input = row() as Record<string, unknown>;
      delete input[key];
      await expect(createHistory(input), key).rejects.toThrow();
    }
    await expect(createHistory(row({ slot: 'brunch' }))).rejects.toThrow();
    await expect(createHistory(row({ portion: -1 }))).rejects.toThrow();
  });
  it('cannot save the same recipe twice for one user, day and slot', async () => {
    const userId = id();
    const recipeId = id();
    await createHistory(row({ userId, recipeId }));
    await expect(createHistory(row({ userId, recipeId }))).rejects.toMatchObject({ code: 11000 });
  });
  it('allows the same recipe on another day, another slot, or for another user', async () => {
    const userId = id();
    const recipeId = id();
    await createHistory(row({ userId, recipeId }));
    await createHistory(row({ userId, recipeId, date: new Date(MONDAY.getTime() + DAY_MS) }));
    await createHistory(row({ userId, recipeId, slot: 'dinner' }));
    await createHistory(row({ recipeId }));
    expect(await MealHistoryModel.countDocuments({ recipeId })).toBe(4);
  });
  it('has indexes on userId and date, and on the plan', async () => {
    const keys = await indexKeys(MealHistoryModel);
    expect(keys).toContain('{"userId":1,"date":1,"slot":1,"recipeId":1}');
    expect(keys).toContain('{"userId":1,"date":-1}');
    expect(keys).toContain('{"planId":1}');
  });
  it('a plan can be removed from history by planId', async () => {
    const planId = id();
    await createHistory(row({ planId }));
    await createHistory(row({ planId, slot: 'dinner' }));
    await createHistory(row());
    await MealHistoryModel.deleteMany({ planId });
    expect(await MealHistoryModel.countDocuments()).toBe(1);
  });
});

describe('Profile: pinned meals and the "I avoid" list', () => {
  const profile = (overrides: Record<string, unknown> = {}) => ({ userId: id(), mainGoal: 'lose', ...overrides });
  const pin = (weekday: number, slot: string) => ({ recipeId: id(), weekday, slot });

  it('both lists start empty', async () => {
    const saved = await createProfile(profile());
    expect(saved.pinnedMeals).toEqual([]);
    expect(saved.avoidFoodIds).toEqual([]);
  });
  it('saves pins and avoided foods', async () => {
    const food = id();
    const saved = await createProfile(profile({ pinnedMeals: [pin(0, 'breakfast'), pin(6, 'dinner')], avoidFoodIds: [food] }));
    expect(saved.pinnedMeals).toHaveLength(2);
    expect(saved.avoidFoodIds[0]?.toString()).toBe(food.toString());
  });
  it('rejects a bad weekday, slot or missing recipe', async () => {
    await expect(createProfile(profile({ pinnedMeals: [pin(7, 'lunch')] }))).rejects.toThrow();
    await expect(createProfile(profile({ pinnedMeals: [pin(-1, 'lunch')] }))).rejects.toThrow();
    await expect(createProfile(profile({ pinnedMeals: [pin(1.5, 'lunch')] }))).rejects.toThrow();
    await expect(createProfile(profile({ pinnedMeals: [pin(1, 'brunch')] }))).rejects.toThrow();
    await expect(createProfile(profile({ pinnedMeals: [{ weekday: 1, slot: 'lunch' }] }))).rejects.toThrow();
  });
  it('allows only one pin for each weekday and slot', async () => {
    await expect(createProfile(profile({ pinnedMeals: [pin(2, 'lunch'), pin(2, 'lunch')] }))).rejects.toThrow(/one pinned meal/);
    await createProfile(profile({ pinnedMeals: [pin(2, 'lunch'), pin(2, 'dinner'), pin(3, 'lunch')] }));
  });
  it('allows 28 pins and not 29', async () => {
    const all = [0, 1, 2, 3, 4, 5, 6].flatMap((d) => ['breakfast', 'lunch', 'snack', 'dinner'].map((s) => pin(d, s)));
    expect(all).toHaveLength(28);
    await createProfile(profile({ pinnedMeals: all }));
    await expect(createProfile(profile({ pinnedMeals: [...all, pin(0, 'breakfast')] }))).rejects.toThrow();
  });
  it('the avoid list has no repeats and at most 100 foods', async () => {
    const food = id();
    await expect(createProfile(profile({ avoidFoodIds: [food, food] }))).rejects.toThrow(/twice/);
    await createProfile(profile({ avoidFoodIds: Array.from({ length: 100 }, id) }));
    await expect(createProfile(profile({ avoidFoodIds: Array.from({ length: 101 }, id) }))).rejects.toThrow(/At most 100/);
  });
  it('$addToSet keeps the avoid list free of repeats', async () => {
    const food = id();
    const saved = await createProfile(profile());
    await ProfileModel.updateOne({ _id: saved._id }, { $addToSet: { avoidFoodIds: food } });
    await ProfileModel.updateOne({ _id: saved._id }, { $addToSet: { avoidFoodIds: food } });
    expect((await ProfileModel.findById(saved._id))?.avoidFoodIds).toHaveLength(1);
  });
  it('still has the unique userId index', async () => {
    const userId = id();
    await createProfile(profile({ userId }));
    await expect(createProfile(profile({ userId }))).rejects.toMatchObject({ code: 11000 });
  });
});
