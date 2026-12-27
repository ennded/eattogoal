import { describe, expect, it } from 'vitest';
import type { MealType } from '../schemas/enums.js';
import { worseMisses } from '../plans/dayMisses.js';
import { buildWeek, summarizeWeek, type WeekDay } from './buildWeek.js';
import { MAX_ADDED_PER_MEAL, changeDish, dishOptions, removeDish, removeSide } from './changeDay.js';
import { createRng } from './rng.js';
import { findOutdatedMeals, swapMeal, type PlanContext } from './swapMeal.js';
import type { FoodLookup, PlannerProfile, PlannerRecipe } from './types.js';

const NOW = new Date('2026-06-15T09:00:00Z');
const MONDAY = '2026-06-15';

function recipe(id: string, slot: MealType, kcal: number, protein: number, overrides: Partial<PlannerRecipe> = {}): PlannerRecipe {
  return {
    id, name: `Dish ${id}`, ingredients: [{ foodId: `f-${id}`, rawGrams: 100 }], mealTypes: [slot], regions: [], styles: [], tags: [],
    status: 'approved', dietType: 'veg', jainSafe: true, allergens: [], costPerServing: 20, serving: { unit: 'katori', quantity: 1 },
    nutrition: { kcal, protein, carbs: Math.round((kcal * 0.55) / 4), fat: Math.round((kcal * 0.25) / 9), fibre: 5 },
    ...overrides,
  };
}
const base = (): PlannerRecipe[] =>
  ([['b', 'breakfast', 480, 25], ['l', 'lunch', 680, 30], ['s', 'snack', 190, 15], ['d', 'dinner', 580, 30]] as const).flatMap(([prefix, slot, kcal, protein]) =>
    Array.from({ length: 8 }, (_, i) => recipe(`${prefix}${i + 1}`, slot, kcal + (i % 3) * 10, protein)),
  );
const profile = (overrides: Partial<PlannerProfile> = {}): PlannerProfile => ({
  dietType: 'veg', allergens: [], avoidFoodIds: [], neverRecipeIds: [], dislikes: [], weeklyBudgetInr: 3500, householdSize: 2, ...overrides,
});
function context(extra: PlannerRecipe[] = [], overrides: Partial<PlanContext> = {}): PlanContext {
  const recipes = [...base(), ...extra];
  const foods: FoodLookup = Object.fromEntries(recipes.map((r) => [`f-${r.id}`, { name: `Plain ${r.id}`, proteinPer100g: 10 }]));
  return {
    recipes, foods, profile: profile(), targets: { calories: 2000, protein: 100, fat: 56, carbs: 250 }, calorieFloor: 1200,
    mainGoal: 'eat_healthy', addOns: [], now: NOW, ...overrides,
  };
}
const week = (c: PlanContext) => buildWeek({ ...c, weekStart: MONDAY }, createRng(3)).days;
const lunch = { date: MONDAY, slot: 'lunch' as const };
const mealsIn = (days: WeekDay[], slot: MealType) => days[0]!.meals.filter((m) => m.slot === slot);
function must<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  if (!result.ok) throw new Error(JSON.stringify(result));
  return result as Extract<T, { ok: true }>;
}
const sumOf = (day: WeekDay, key: 'kcal' | 'protein' | 'carbs' | 'fat' | 'costInr') => day.meals.reduce((s, m) => s + m[key], 0);

describe('add and remove a dish', () => {
  const extra = recipe('x-roti', 'dinner', 120, 4);
  const c = context([extra]);
  const days = week(c);

  it('adds one serving to any meal, and works out the day, the week and the cost again', () => {
    const result = must(changeDish(days, c, lunch, 'x-roti', 'add'));
    const day = result.days[0]!;
    expect(mealsIn(result.days, 'lunch')).toHaveLength(2);
    expect(mealsIn(result.days, 'lunch')[1]).toMatchObject({ recipeId: 'x-roti', portion: 1, isAdded: true, kcal: 120 });
    expect(day.totals.kcal).toBe(days[0]!.totals.kcal + 120);
    for (const key of ['kcal', 'protein', 'carbs', 'fat', 'costInr'] as const) expect(day.totals[key], key).toBeCloseTo(sumOf(day, key), 1);
    expect(result.summary).toEqual(summarizeWeek(result.days, c.profile));
    expect(result.summary.estimatedGroceryCostInr).toBeGreaterThan(summarizeWeek(days, c.profile).estimatedGroceryCostInr);
    expect(result.days.slice(1)).toEqual(days.slice(1));
    expect(findOutdatedMeals(result.days, c)).toEqual([]); // a dinner dish at lunch is fine when the user added it
  });

  it('removing it gives the same meals and numbers as before, and a planned dish cannot be removed', () => {
    const added = must(changeDish(days, c, lunch, 'x-roti', 'add'));
    const removed = must(removeDish(added.days, c, lunch, 'x-roti'));
    expect(removed.days).toEqual(days);
    expect(removed.summary).toEqual(summarizeWeek(days, c.profile));
    expect(removeDish(days, c, lunch, mealsIn(days, 'lunch')[0]!.recipeId!)).toEqual({ ok: false, reason: 'no_meal' });
  });

  it('never the same dish twice in a meal, and only a few more', () => {
    let now = must(changeDish(days, c, lunch, 'x-roti', 'add')).days;
    expect(changeDish(now, c, lunch, 'x-roti', 'add')).toEqual({ ok: false, reason: 'in_meal' });
    for (const id of ['s1', 's2'].slice(0, MAX_ADDED_PER_MEAL - 1)) now = must(changeDish(now, c, lunch, id, 'add')).days;
    expect(changeDish(now, c, lunch, 's3', 'add')).toEqual({ ok: false, reason: 'meal_full' });
  });

  it('a one-tap swap keeps the added dish, also in the same meal', () => {
    const added = must(changeDish(days, c, lunch, 'x-roti', 'add')).days;
    for (const slot of ['lunch', 'dinner'] as const) {
      const swapped = must(swapMeal(added, c, { date: MONDAY, slot }));
      expect(mealsIn(swapped.days, 'lunch').filter((m) => m.isAdded).map((m) => m.recipeId)).toEqual(['x-roti']);
      expect(mealsIn(swapped.days, slot)[0]!.recipeId).not.toBe(mealsIn(added, slot)[0]!.recipeId);
      expect(swapped.days[0]!.totals.kcal).toBe(sumOf(swapped.days[0]!, 'kcal'));
    }
  });
});

describe('removeSide', () => {
  const curd = { id: 'curd', name: 'Curd', dietType: 'veg' as const, jainSafe: true, allergens: ['milk' as const], foodIds: ['curd'], nutrition: { kcal: 90, protein: 11, carbs: 7, fat: 5 }, costPerServing: 12, homeMeasure: '1 katori curd', rawGrams: 150 };
  const c = context([], { sides: [curd] });
  const start = week({ ...c, sides: [] });
  const side = { ...mealsIn(start, 'lunch')[0]!, kind: 'side' as const, recipeId: 'curd', name: 'Curd', portion: 1, kcal: 90, protein: 11, carbs: 7, fat: 5, costInr: 12 };
  const days = start.map((d, i) => (i === 0 ? { ...d, meals: [...d.meals, side] } : d));

  it('takes out only the side, and works out the day, the week and the cost again', () => {
    const result = must(removeSide(days, c, lunch, 'curd'));
    const day = result.days[0]!;
    expect(day.meals).toEqual(start[0]!.meals);
    for (const key of ['kcal', 'protein', 'carbs', 'fat', 'costInr'] as const) expect(day.totals[key], key).toBeCloseTo(sumOf(day, key), 1);
    expect(result.summary).toEqual(summarizeWeek(result.days, c.profile));
    expect(result.days.slice(1)).toEqual(days.slice(1));
  });
  it('never takes out a dish, or a side of another meal', () => {
    expect(removeSide(days, c, lunch, mealsIn(days, 'lunch')[0]!.recipeId!)).toEqual({ ok: false, reason: 'no_meal' });
    expect(removeSide(days, c, { date: MONDAY, slot: 'dinner' }, 'curd')).toEqual({ ok: false, reason: 'no_meal' });
  });
});

describe('what is always blocked', () => {
  const bad = [
    recipe('x-nuts', 'lunch', 680, 30, { allergens: ['peanut'] }),
    recipe('x-meat', 'lunch', 680, 30, { dietType: 'nonveg' }),
    recipe('x-avoid', 'lunch', 680, 30),
    recipe('x-never', 'lunch', 680, 30),
  ];
  const c = context(bad, { profile: profile({ allergens: ['peanut'], avoidFoodIds: ['f-x-avoid'], neverRecipeIds: ['x-never'] }) });
  const days = week(c);
  it.each([['x-nuts', 'allergen'], ['x-meat', 'diet'], ['x-avoid', 'avoided_ingredient'], ['x-never', 'never']])('%s: %s, for swap and for add', (id, reason) => {
    for (const change of ['swap', 'add'] as const) {
      expect(changeDish(days, c, lunch, id, change)).toEqual({ ok: false, reason });
      const options = dishOptions(days, c, lunch, change);
      expect(options.find((o) => o.recipe.id === id)?.blocked).toBe(reason);
      // Blocked ones are after every dish that can be chosen
      expect(options.slice(options.findIndex((o) => o.blocked)).every((o) => o.blocked)).toBe(true);
    }
  });
  it('a draft or retired recipe is not even listed, and a swap keeps to dishes of that meal', () => {
    const more = context([recipe('x-draft', 'lunch', 680, 30, { status: 'draft' })]);
    expect(changeDish(week(more), more, lunch, 'x-draft', 'add')).toEqual({ ok: false, reason: 'no_dish' });
    expect(changeDish(week(more), more, lunch, 'd1', 'swap')).toEqual({ ok: false, reason: 'no_dish' });
  });

  it('Jain: no dal dish next to a curd dish in the same meal, also when the diet changes later', () => {
    const jain = context([recipe('x-curd', 'lunch', 100, 5), recipe('x-dal', 'lunch', 100, 5)], { profile: profile({ dietType: 'jain' }) });
    jain.foods['f-x-curd'] = { name: 'Curd', proteinPer100g: 4 };
    jain.foods['f-x-dal'] = { name: 'Moong dal', proteinPer100g: 24 };
    const start = buildWeek({ ...jain, recipes: base(), weekStart: MONDAY }, createRng(3)).days;
    const withCurd = must(changeDish(start, jain, lunch, 'x-curd', 'add')).days;
    expect(changeDish(withCurd, jain, lunch, 'x-dal', 'add')).toEqual({ ok: false, reason: 'diet' });
    expect(changeDish(withCurd, jain, { date: MONDAY, slot: 'dinner' }, 'x-dal', 'add').ok).toBe(true);
    const veg = { ...jain, profile: profile() };
    const both = must(changeDish(withCurd, veg, lunch, 'x-dal', 'add')).days;
    expect(findOutdatedMeals(both, veg)).toEqual([]);
    expect(findOutdatedMeals(both, jain)).toEqual([lunch]);
  });
});

describe('a dish that goes against the goal', () => {
  const c = context([recipe('x-heavy', 'lunch', 900, 10), recipe('x-tiny', 'lunch', 60, 2)]);
  const days = week(c);
  const optionFor = (id: string, change: 'swap' | 'add') => dishOptions(days, c, lunch, change).find((o) => o.recipe.id === id)!;

  it('is allowed, and says which target it misses and by how much', () => {
    const heavy = optionFor('x-heavy', 'add');
    expect(heavy.blocked).toBeNull();
    const [miss] = worseMisses(days[0]!, heavy.day, c.targets);
    expect(miss).toEqual({ rule: 'calories', direction: 'high', amount: heavy.day.totals.kcal - 2000 });
    expect(must(changeDish(days, c, lunch, 'x-heavy', 'add')).days[0]!.checkPassed).toBe(false);
  });
  it('a dish that brings a bad day closer to its targets has no warning', () => {
    const bad = must(changeDish(days, c, lunch, 'x-heavy', 'add')).days;
    const better = must(removeDish(bad, c, lunch, 'x-heavy')).days;
    expect(worseMisses(bad[0]!, better[0]!, c.targets)).toEqual([]);
  });
  it('soya over the limits is a warning in the list, and never a one-tap swap', () => {
    const soy = [1, 2, 3].map((i) => recipe(`x-soy${i}`, (['breakfast', 'lunch', 'dinner'] as const)[i - 1]!, 500, 30, { allergens: ['soy'] }));
    const s = context(soy);
    const start = buildWeek({ ...s, recipes: base(), weekStart: MONDAY }, createRng(3)).days;
    const one = must(changeDish(start, s, lunch, 'x-soy2', 'swap')).days;
    const dinner = { date: MONDAY, slot: 'dinner' as const };
    expect(dishOptions(one, s, dinner, 'swap').find((o) => o.recipe.id === 'x-soy3')).toMatchObject({ blocked: null, tooMuchSoya: true });
    const others = base().filter((r) => r.mealTypes[0] === 'dinner').map((r) => r.id);
    expect(swapMeal(one, s, dinner, others)).toEqual({ ok: false, reason: 'no_option' });
  });
});

describe('the lowest safe calories', () => {
  const tiny = recipe('x-tiny', 'lunch', 60, 40);
  // The floor is close to the target, and tiny is the only other lunch.
  const c = context([tiny], { calorieFloor: 1900 });
  const days = buildWeek({ ...c, recipes: base(), weekStart: MONDAY }, createRng(3)).days;
  const lunches = base().filter((r) => r.mealTypes[0] === 'lunch').map((r) => r.id);

  it('a one-tap swap never goes below them, also on a day with an added dish', () => {
    // Only one other portion of the other meals is possible, so they cannot make up for the tiny lunch.
    const fixed = { ...c, recipes: c.recipes.map((r) => (r.id === 'x-tiny' ? r : { ...r, serving: { unit: 'piece', quantity: 1 } })) };
    expect(swapMeal(days, fixed, lunch, lunches)).toEqual({ ok: false, reason: 'no_option' });
    const added = must(changeDish(days, fixed, { date: MONDAY, slot: 'dinner' }, 's8', 'add')).days;
    expect(swapMeal(added, fixed, lunch, lunches)).toEqual({ ok: false, reason: 'no_option' });
    // With other lunches left it still finds one, and the day stays above
    const other = must(swapMeal(days, fixed, lunch));
    expect(other.days[0]!.totals.kcal).toBeGreaterThanOrEqual(1900);
  });
  it('the user may pick such a dish, and the list says so', () => {
    expect(dishOptions(days, c, lunch, 'swap').find((o) => o.recipe.id === 'x-tiny')).toMatchObject({ blocked: null, belowFloor: true });
    expect(changeDish(days, c, lunch, 'x-tiny', 'swap').ok).toBe(true);
  });
});
