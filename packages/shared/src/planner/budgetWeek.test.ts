import { describe, expect, it, vi } from 'vitest';
import { buildGroceryList, sumNeeds, type ShopItem } from '../grocery/groceryList.js';
import type { MealType } from '../schemas/enums.js';
import { balanceWeek } from './balanceWeek.js';
import { MAX_BUDGET_TRIES, MIN_DIFFERENT_DISHES, fitWeekToBudget, type FitOptions } from './budgetWeek.js';
import { BUDGET_WARNING } from './buildDay.js';
import { buildWeek, type BuiltWeek, type WeekContext } from './buildWeek.js';
import { createRng } from './rng.js';
import type { FoodLookup, PlannerRecipe } from './types.js';

// The budget counts for the grocery list: full packs, minus food at home. Made-up dishes and prices only.

const SEEDS = [1, 2, 3, 4, 5, 6];
/** Every plain food is a pack of Rs 20. These two are a big, expensive pack of which a dish uses only a little. */
const EXPENSIVE = { 'f-saffron': 900, 'f-cashew': 700 };

/** 10 dishes for each meal, each with its own cheap food. Every other breakfast needs saffron, every other dinner cashew. */
function fixture() {
  const recipes: PlannerRecipe[] = [];
  const foods: FoodLookup = { 'f-saffron': { name: 'Saffron', proteinPer100g: 1 }, 'f-cashew': { name: 'Cashew', proteinPer100g: 1 } };
  const add = (prefix: string, slot: MealType, kcal: number, protein: number, extra?: string) => {
    for (let i = 1; i <= 10; i++) {
      const id = `${prefix}${i}`;
      recipes.push({
        id, name: `Dish ${id}`, mealTypes: [slot], regions: [], styles: [], tags: [], status: 'approved', dietType: 'veg', jainSafe: true, allergens: [], costPerServing: 20,
        ingredients: [{ foodId: `f-${id}`, rawGrams: 100 }, ...(extra && i % 2 === 0 ? [{ foodId: extra, rawGrams: 1 }] : [])],
        serving: { unit: 'katori', quantity: 1 },
        nutrition: { kcal: kcal + (i % 3) * 10 - 10, protein, carbs: Math.round((kcal * 0.55) / 4), fat: Math.round((kcal * 0.25) / 9), fibre: 5 },
      });
      foods[`f-${id}`] = { name: `Plain ${id}`, proteinPer100g: 10 };
    }
  };
  add('b', 'breakfast', 480, 25, 'f-saffron');
  add('l', 'lunch', 680, 30);
  add('s', 'snack', 190, 15);
  add('d', 'dinner', 580, 30, 'f-cashew');
  return { recipes, foods };
}

const base = fixture();
const context = (overrides: Partial<WeekContext> = {}): WeekContext => ({
  recipes: base.recipes,
  profile: { dietType: 'veg', allergens: [], avoidFoodIds: [], neverRecipeIds: [], dislikes: [], weeklyBudgetInr: 1000, householdSize: 1, budgetByList: true },
  targets: { calories: 2000, protein: 100, fat: 56, carbs: 250 },
  calorieFloor: 1200,
  mainGoal: 'eat_healthy',
  addOns: [],
  foods: base.foods,
  now: new Date('2026-06-15T09:00:00Z'),
  weekStart: '2026-06-15',
  ...overrides,
});
const shop: ShopItem[] = Object.keys(base.foods).map((foodId) => ({
  id: `i-${foodId}`, name: foodId, foodIds: [foodId], packSizes: [{ label: '1 kg', grams: 1000 }], shelfLifeDays: 30,
  pricePer100g: (EXPENSIVE[foodId as keyof typeof EXPENSIVE] ?? 20) / 10, priceSource: 'mock',
}));
const priceWith = (pantry: { foodId: string; grams: number }[] = [], items = shop) => (week: BuiltWeek) =>
  buildGroceryList(sumNeeds(week.days, { recipes: base.recipes, sides: [] }, 1).map((n) => ({ ...n, name: n.foodId })), pantry, items);

const dishes = (week: BuiltWeek) => week.days.flatMap((d) => d.meals).flatMap((m) => (m.kind === 'recipe' ? [m.recipeId!] : []));
const failing = (week: BuiltWeek) => week.days.filter((d) => !d.checkPassed).length;
async function fit(seed: number, options: Partial<FitOptions> = {}, ctx = context()) {
  const first = buildWeek(ctx, createRng(seed));
  const price = options.price ?? priceWith();
  return { first, before: price(first).totalCostInr, ...(await fitWeekToBudget(first, ctx, { seed, limitInr: 1000, price, ...options })) };
}

describe('fitWeekToBudget', () => {
  it.each(SEEDS)('seed %i: finds a week whose full packs fit the budget, on target and with enough different dishes', async (seed) => {
    const { first, before, week, list, fits } = await fit(seed);
    expect(before).toBeGreaterThan(1000);
    expect(fits).toBe(true);
    expect(list.totalCostInr).toBeLessThanOrEqual(1000);
    expect(list).toEqual(priceWith()(week));
    expect(failing(week)).toBeLessThanOrEqual(failing(first));
    expect(week.misses).toBeLessThanOrEqual(first.misses);
    expect(week.days.every((d) => d.meals.length >= 4)).toBe(true);
    expect(new Set(dishes(week)).size).toBeGreaterThanOrEqual(MIN_DIFFERENT_DISHES);
  });

  it('keeps the first week when it already fits', async () => {
    const { first, week, fits } = await fit(1, { limitInr: 100_000 });
    expect([fits, week === first]).toEqual([true, true]);
  });

  it('says so when nothing fits, and gives the lowest total it found', async () => {
    const totals: number[] = [];
    const price: FitOptions['price'] = (week) => {
      const list = priceWith()(week);
      totals.push(list.totalCostInr);
      return list;
    };
    const { first, before, week, list, fits } = await fit(2, { limitInr: 50, price });
    expect(fits).toBe(false);
    expect(list.totalCostInr).toBeLessThan(before);
    expect(list.totalCostInr).toBe(Math.min(...totals));
    // Never at the cost of the targets
    expect(failing(week)).toBeLessThanOrEqual(failing(first));
  });

  it('food at home is not paid for, so its dishes can stay', async () => {
    const atHome = priceWith([{ foodId: 'f-saffron', grams: 1000 }, { foodId: 'f-cashew', grams: 1000 }]);
    const { first, week, fits } = await fit(3, { price: atHome });
    expect(priceWith()(first).totalCostInr).toBeGreaterThan(1000);
    expect([fits, week === first]).toEqual([true, true]);
  });

  it('a pinned dish stays, also when it is expensive', async () => {
    const { week } = await fit(4, {}, context({ pins: [{ recipeId: 'b2', weekday: 0, slot: 'breakfast' }] }));
    expect(dishes(week)).toContain('b2');
  });

  it('never uses a dish that the allergy rule blocks, however cheap', async () => {
    const recipes = base.recipes.map((r) => (r.id === 'b1' || r.id === 'd1' ? { ...r, allergens: ['milk' as const], costPerServing: 1 } : r));
    const ctx = context({ recipes });
    ctx.profile = { ...ctx.profile, allergens: ['milk'] };
    const used = dishes((await fit(5, {}, ctx)).week);
    expect(used).not.toContain('b1');
    expect(used).not.toContain('d1');
  });

  it('a missing price does not count as cheap', async () => {
    const unpriced = shop.filter((item) => item.id !== 'i-f-l1');
    const price = priceWith([], unpriced);
    const { first, list } = await fit(6, { price });
    expect(list.unpricedCount).toBeLessThanOrEqual(price(first).unpricedCount);
  });

  it('stops after the most tries', async () => {
    const pause = vi.fn(async () => undefined);
    const none = await fit(1, { limitInr: 1, pause, maxTries: 0 });
    expect([none.week === none.first, none.fits, pause.mock.calls.length]).toEqual([true, false, 0]);
    await fit(1, { limitInr: 1, pause, maxTries: 3 });
    expect(pause).toHaveBeenCalledTimes(3);
    pause.mockClear();
    await fit(1, { limitInr: 1, pause });
    expect(pause).toHaveBeenCalledTimes(MAX_BUDGET_TRIES);
  });

  it.each(SEEDS)('seed %i: the same input always gives the same week, also on a slow computer', async (seed) => {
    // Nothing fits Rs 1, so every try is used. The second run sees a clock that jumps a minute at each look.
    const run = async () => {
      const ctx = context();
      const { week } = await fit(seed, { limitInr: 1 }, ctx);
      return balanceWeek(week, ctx, { price: (days) => priceWith()({ ...week, days }), limitInr: 1 });
    };
    const fast = await run();
    const { performance } = globalThis as unknown as { performance: { now: () => number } }; // not in the types of this package
    let clock = 0;
    const spies = [vi.spyOn(performance, 'now'), vi.spyOn(Date, 'now')].map((spy) => spy.mockImplementation(() => (clock += 60_000)));
    try {
      expect(await run()).toEqual(fast);
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
  });
});

describe('budgetByList', () => {
  it('the cost of the grams no longer drops dishes or warns', () => {
    const ctx = context();
    ctx.profile = { ...ctx.profile, weeklyBudgetInr: 100 };
    const week = buildWeek(ctx, createRng(1));
    expect(dishes(week)).toHaveLength(28);
    expect([...week.warnings, ...week.days.flatMap((d) => d.warnings)]).not.toContain(BUDGET_WARNING);
  });
});

describe('hidden dishes', () => {
  const recipes = base.recipes.map((r) => (r.id === 'b1' ? { ...r, hidden: true } : r));

  it('are never planned', () => {
    for (const seed of SEEDS) expect(dishes(buildWeek(context({ recipes }), createRng(seed)))).not.toContain('b1');
  });

  it('are left out when pinned, and the week says so', () => {
    const week = buildWeek(context({ recipes, pins: [{ recipeId: 'b1', weekday: 0, slot: 'breakfast' }] }), createRng(1));
    expect(dishes(week)).not.toContain('b1');
    expect(week.warnings.some((w) => w.includes('was left out because we no longer suggest it'))).toBe(true);
  });
});
