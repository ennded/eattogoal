import { describe, expect, it, vi } from 'vitest';
import { buildGroceryList, sumNeeds, type GroceryList, type ShopItem } from '../grocery/groceryList.js';
import type { MealType } from '../schemas/enums.js';
import { WEEK_CALORIE_TOLERANCE, balanceWeek, weekCalorieGap, type BalanceOptions } from './balanceWeek.js';
import { buildWeek, summarizeWeek, type BuiltWeek, type WeekContext, type WeekDay } from './buildWeek.js';
import { portionOptions } from './portion.js';
import { createRng } from './rng.js';
import type { FoodLookup, PlannerRecipe } from './types.js';

// Made-up dishes and prices only.
const SEEDS = [1, 2, 3, 4, 5, 6];
const SLOT_KCAL = { breakfast: [480, 26], lunch: [680, 32], snack: [190, 15], dinner: [580, 32] } as const;

function dish(id: string, slot: MealType, kcal: number, protein: number, extra: Partial<PlannerRecipe> = {}): PlannerRecipe {
  return {
    id, name: `Dish ${id}`, mealTypes: [slot], regions: [], styles: [], tags: [], status: 'approved', dietType: 'veg', jainSafe: true, allergens: [], costPerServing: 20,
    ingredients: [{ foodId: `f-${id}`, rawGrams: 100 }], serving: { unit: 'katori', quantity: 1 },
    nutrition: { kcal, protein, carbs: Math.round((kcal * 0.55) / 4), fat: Math.round((kcal * 0.25) / 9), fibre: 5 }, ...extra,
  };
}
const base = (extra: Partial<PlannerRecipe> = {}) =>
  (Object.entries(SLOT_KCAL) as [MealType, readonly [number, number]][]).flatMap(([slot, [kcal, protein]]) => Array.from({ length: 10 }, (_, i) => dish(`${slot[0]}${i}`, slot, kcal + (i % 3) * 10 - 10, protein, extra)));
const targetsOf = (calories: number) => ({ calories, protein: 100, fat: Math.round((calories * 0.25) / 9), carbs: Math.round((calories * 0.55) / 4) });
function context(overrides: Partial<WeekContext> = {}): WeekContext {
  const recipes = overrides.recipes ?? base();
  const foods: FoodLookup = Object.fromEntries(recipes.flatMap((r) => r.ingredients.map((i) => [i.foodId, { name: `Plain ${i.foodId}`, proteinPer100g: 10 }])));
  return {
    recipes, foods, profile: { dietType: 'veg', allergens: [], avoidFoodIds: [], neverRecipeIds: [], dislikes: [], weeklyBudgetInr: 5000, householdSize: 1, budgetByList: true },
    targets: targetsOf(2000), calorieFloor: 1200, mainGoal: 'eat_healthy', addOns: [], now: new Date('2026-06-15T09:00:00Z'), weekStart: '2026-06-15', ...overrides,
  };
}
/** Rs 2 for each 100 g, in packs of 10 g: a bigger portion costs more. */
const priceWith = (c: WeekContext) => {
  const shop: ShopItem[] = Object.keys(c.foods).map((foodId) => ({ id: foodId, name: foodId, foodIds: [foodId], packSizes: [{ label: '10 g', grams: 10 }], shelfLifeDays: 30, pricePer100g: 20, priceSource: 'mock' }));
  return (days: WeekDay[]): GroceryList => buildGroceryList(sumNeeds(days, { recipes: c.recipes, sides: [] }, 1).map((n) => ({ ...n, name: n.foodId })), [], shop);
};
/** A week for 2,000 kcal, and the same user with another target: so the week is too low or too high for it. */
const weekFor = (c: WeekContext, seed: number, extra: Partial<WeekContext> = {}) => buildWeek({ ...c, targets: targetsOf(2000), ...extra }, createRng(seed));
const balance = (week: BuiltWeek, c: WeekContext, options: Partial<BalanceOptions> = {}) => balanceWeek(week, c, { price: priceWith(c), limitInr: 1e6, ...options });
const gapOf = (week: BuiltWeek, c: WeekContext) => Math.abs(weekCalorieGap(week.days, c.targets.calories));
const ids = (days: WeekDay[]) => days.map((d) => d.meals.map((m) => m.recipeId));

describe('balanceWeek', () => {
  it.each([['lose', 1870], ['eat_healthy', 2000], ['gain', 2140]] as const)('%s: the average is within 3%%, and every day keeps its own checks', async (mainGoal, calories) => {
    const c = context({ mainGoal, targets: targetsOf(calories) });
    for (const seed of SEEDS) {
      const first = weekFor(c, seed);
      const { week, stoppedBy } = await balance(first, c);
      expect(gapOf(week, c)).toBeLessThanOrEqual(WEEK_CALORIE_TOLERANCE);
      expect(stoppedBy).toBeNull();
      week.days.forEach((day) => {
        expect(day.failedRules).toEqual([]);
        expect(day.proteinMet).toBe(true);
        expect(Math.abs(day.totals.kcal / calories - 1)).toBeLessThanOrEqual(0.1);
      });
      expect(week.averages).toEqual(summarizeWeek(week.days, c.profile).averages);
    }
  });

  it('a week that is close already is not touched', async () => {
    const first = weekFor(context(), 1);
    expect((await balance(first, context({ targets: targetsOf(Math.round(first.averages.kcal * 1.02)) }))).week).toBe(first);
  });

  it('changes portions first: the dishes stay when that is enough, and only normal portions are used', async () => {
    const c = context({ targets: targetsOf(2140) });
    for (const seed of SEEDS) {
      const first = weekFor(c, seed);
      const { week } = await balance(first, c);
      expect(ids(week.days)).toEqual(ids(first.days));
      for (const meal of week.days.flatMap((d) => d.meals)) {
        const recipe = c.recipes.find((r) => r.id === meal.recipeId)!;
        expect(portionOptions(recipe, c.foods).map((o) => o.portion)).toContain(meal.portion);
      }
    }
  });

  it('bhakri stay whole, in the portion and in the name', async () => {
    const side = { id: 'bhakri' as const, name: 'jowar bhakri', pieces: 2, ingredients: [], dietType: 'veg' as const, jainSafe: true, allergens: [], nutrition: { kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 }, costPerServing: 0 };
    const recipes = base().map((r) => (r.mealTypes.includes('lunch') || r.mealTypes.includes('dinner') ? { ...r, name: `${r.name} with 2 jowar bhakri`, sides: [side.id], sideParts: [side], plain: r } : r));
    const c = context({ recipes, mealSides: [side], targets: targetsOf(2160) });
    const price: BalanceOptions['price'] = () => buildGroceryList([], [], []);
    let moved = 0;
    for (const seed of SEEDS) {
      const { week } = await balance(weekFor(c, seed), c, { price });
      for (const meal of week.days.flatMap((d) => d.meals).filter((m) => m.sides)) {
        expect(Number.isInteger(meal.portion * 2)).toBe(true);
        expect(meal.name).toContain(`with ${meal.portion * 2} jowar bhakri`);
        if (meal.portion !== 1) moved += 1;
      }
    }
    expect(moved).toBeGreaterThan(0);
  });

  /** Pieces cannot move: 1 piece is the only portion. So only another dish can help. */
  const onePiece = { serving: { unit: 'piece', quantity: 1 } };
  const bigger = (Object.entries(SLOT_KCAL) as [MealType, readonly [number, number]][]).flatMap(([slot, [kcal, protein]]) => Array.from({ length: 4 }, (_, i) => dish(`${slot[0]}-big${i}`, slot, Math.round(kcal * 1.25), protein + 4, onePiece)));

  it('then changes dishes, with the variety rules, and keeps pinned dishes', async () => {
    const small = base(onePiece);
    const c = context({ recipes: [...small, ...bigger], targets: targetsOf(2120), pins: [{ recipeId: 'l1', weekday: 2, slot: 'lunch' }] });
    for (const seed of SEEDS) {
      const first = weekFor({ ...c, recipes: small }, seed);
      const { week, stoppedBy } = await balance(first, c);
      expect(stoppedBy).toBeNull();
      expect(gapOf(week, c)).toBeLessThanOrEqual(WEEK_CALORIE_TOLERANCE);
      expect(ids(week.days)).not.toEqual(ids(first.days));
      expect(week.days.flatMap((d) => d.meals).find((m) => m.isPinned)).toMatchObject({ recipeId: 'l1', slot: 'lunch' });
      week.days.forEach((day, i) => {
        const today = ids([day])[0]!;
        expect(new Set(today).size).toBe(today.length);
        expect(ids(week.days.slice(i + 1, i + 2)).flat().filter((id) => today.includes(id))).toEqual([]);
      });
      const all = ids(week.days).flat();
      const twice = (list: (string | null)[]) => list.length - new Set(list).size;
      expect(twice(all)).toBeLessThanOrEqual(twice(ids(first.days).flat()));
    }
  });

  it('never brings in a dish that breaks the allergy, diet, Jain, "I avoid" or same-dish rules', async () => {
    const small = base({ ...onePiece, dietType: 'vegan' });
    const bad: Partial<PlannerRecipe>[] = [{ allergens: ['peanut'] }, { dietType: 'nonveg' }, { jainSafe: false }, { ingredients: [{ foodId: 'avoid', rawGrams: 10 }] }, { status: 'draft' }, { sameDish: 'x', fromSource: true }];
    for (const [n, wrong] of bad.entries()) {
      const mine = small.map((r) => (wrong.sameDish ? { ...r, sameDish: 'x' } : r));
      const c = context({ recipes: [...mine, ...bigger.map((r) => ({ ...r, ...wrong }))], targets: targetsOf(2120) });
      c.profile = { ...c.profile, dietType: 'jain', allergens: ['peanut'], avoidFoodIds: ['avoid'] };
      const { week } = await balance(weekFor({ ...c, recipes: mine }, n + 1), c);
      expect(ids(week.days).flat().filter((id) => id!.includes('-big')), JSON.stringify(wrong)).toEqual([]);
    }
  });

  it('never goes below the calorie floor: the closest week comes back', async () => {
    const c = context({ targets: targetsOf(1880), calorieFloor: 1960 });
    for (const seed of SEEDS) {
      const first = weekFor(c, seed);
      const { week, stoppedBy } = await balance(first, c);
      week.days.forEach((day, i) => expect(day.totals.kcal).toBeGreaterThanOrEqual(Math.min(1960, first.days[i]!.totals.kcal)));
      expect(gapOf(week, c)).toBeLessThanOrEqual(gapOf(first, c));
      expect(gapOf(week, c)).toBeGreaterThan(WEEK_CALORIE_TOLERANCE);
      expect(stoppedBy).toBe('floor');
    }
  });

  it('stays inside the budget, and a week that is over it does not get more expensive', async () => {
    const c = context({ targets: targetsOf(2160) });
    const price = priceWith(c);
    for (const seed of SEEDS) {
      const first = weekFor(c, seed);
      const now = price(first.days).totalCostInr;
      for (const limitInr of [now - 50, now, now + 10]) {
        const { week, list, stoppedBy } = await balance(first, c, { limitInr });
        expect(list.totalCostInr).toBeLessThanOrEqual(Math.max(now, limitInr));
        expect(price(week.days).totalCostInr).toBe(list.totalCostInr);
        if (gapOf(week, c) > WEEK_CALORIE_TOLERANCE) expect(stoppedBy).toBe('budget');
      }
      expect((await balance(first, c, { limitInr: now })).stoppedBy).toBe('budget');
    }
  }, 15_000);

  it('when 3% is not possible the closest week comes back, and it still has every meal', async () => {
    const c = context({ recipes: base(onePiece), targets: targetsOf(2160) });
    const first = weekFor(c, 1);
    const { week, stoppedBy } = await balance(first, c);
    expect(stoppedBy).toBe('no_dish');
    expect(gapOf(week, c)).toBeLessThanOrEqual(gapOf(first, c));
    expect(week.days.map((d) => d.meals.length)).toEqual(first.days.map((d) => d.meals.length));
  });

  it('counts the calories that are noted for treat meals, and keeps the treat', async () => {
    const c = context({ targets: targetsOf(2100) });
    const first = weekFor(c, 2, { treatMealsPerWeek: 2 });
    const { week, stoppedBy } = await balance(first, c);
    expect(stoppedBy).toBeNull();
    const all = week.days.reduce((sum, d) => sum + d.totals.kcal + d.treatKcal, 0) / 7;
    expect(Math.abs(all / 2100 - 1)).toBeLessThanOrEqual(WEEK_CALORIE_TOLERANCE);
    const treats = (w: BuiltWeek) => w.days.flatMap((d) => d.meals.filter((m) => m.isTreat));
    expect(treats(week)).toEqual(treats(first));
  });

  it('the same input always gives the same week, however slow it is', async () => {
    const c = context({ recipes: [...base(onePiece), ...bigger], targets: targetsOf(2160) });
    const slowTurn = async () => {
      for (let i = 0; i < 500; i++) await Promise.resolve();
    };
    const clock = vi.spyOn(Date, 'now');
    for (const maxTries of [1, 5, 40, undefined]) {
      const first = weekFor({ ...c, recipes: base(onePiece) }, 3);
      const before = JSON.stringify(first);
      const fast = await balance(first, c, { maxTries });
      const slow = await balance(first, c, { maxTries, pause: slowTurn });
      expect(slow).toEqual(fast);
      expect(fast.tries).toBeLessThanOrEqual(maxTries ?? Infinity);
      expect(JSON.stringify(first)).toBe(before); // the first week is not changed
    }
    expect((await balance(weekFor({ ...c, recipes: base(onePiece) }, 3), c, { maxTries: 1 })).stoppedBy).toBe('tries');
    expect(clock).not.toHaveBeenCalled();
    clock.mockRestore();
  });
});
