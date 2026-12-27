import { describe, expect, it } from 'vitest';
import type { MealType, UserDietType } from '../schemas/enums.js';
import { buildWeek, isNumberWarning, summarizeWeek, type WeekDay } from './buildWeek.js';
import { sideFits } from './filter.js';
import { createRng } from './rng.js';
import { findOutdatedMeals, swapMeal, type PlanContext } from './swapMeal.js';
import type { FoodLookup, PlannerProfile, PlannerRecipe, ProteinSide } from './types.js';

const NOW = new Date('2026-06-15T09:00:00Z');
const MONDAY = '2026-06-15';
const SEEDS = [1, 2, 3, 4, 5, 6];

function recipe(id: string, slot: MealType, kcal: number, protein: number, overrides: Partial<PlannerRecipe> = {}): PlannerRecipe {
  return {
    id,
    name: `Dish ${id}`,
    ingredients: [{ foodId: `f-${id}`, rawGrams: 100 }],
    mealTypes: [slot],
    regions: [],
    styles: [],
    tags: [],
    status: 'approved',
    dietType: 'veg',
    jainSafe: true,
    allergens: [],
    costPerServing: 20,
    serving: { unit: 'katori', quantity: 1 },
    nutrition: { kcal, protein, carbs: Math.round((kcal * 0.55) / 4), fat: Math.round((kcal * 0.25) / 9), fibre: 5 },
    ...overrides,
  };
}

function recipes(perSlot = 10): PlannerRecipe[] {
  const list: PlannerRecipe[] = [];
  const add = (prefix: string, slot: MealType, kcal: number, protein: number) => {
    for (let i = 1; i <= perSlot; i++) list.push(recipe(`${prefix}${i}`, slot, kcal + (i % 3) * 10 - 10, protein));
  };
  add('b', 'breakfast', 480, 25);
  add('l', 'lunch', 680, 30);
  add('s', 'snack', 190, 15);
  add('d', 'dinner', 580, 30);
  return list;
}

function profile(overrides: Partial<PlannerProfile> = {}): PlannerProfile {
  return { dietType: 'veg', allergens: [], avoidFoodIds: [], neverRecipeIds: [], dislikes: [], weeklyBudgetInr: 3500, householdSize: 1, ...overrides };
}

function context(overrides: Partial<PlanContext> = {}): PlanContext {
  const list = overrides.recipes ?? recipes();
  const foods: FoodLookup = Object.fromEntries(list.map((r) => [`f-${r.id}`, { name: `Plain ${r.id}`, proteinPer100g: 10 }]));
  return {
    recipes: list,
    profile: profile(),
    targets: { calories: 2000, protein: 100, fat: 56, carbs: 250 },
    calorieFloor: 1200,
    mainGoal: 'eat_healthy',
    addOns: [],
    foods,
    now: NOW,
    ...overrides,
  };
}

const curd: ProteinSide = {
  id: 'curd', name: 'Curd', dietType: 'veg', jainSafe: true, allergens: ['milk'], foodIds: ['f-curd'],
  nutrition: { kcal: 90, protein: 11, carbs: 7, fat: 5 }, costPerServing: 12, homeMeasure: '1 katori curd', rawGrams: 150,
};
const eggs: ProteinSide = {
  id: 'egg', name: 'Egg', dietType: 'egg', jainSafe: false, allergens: ['egg'], foodIds: ['f-egg'],
  nutrition: { kcal: 143, protein: 13, carbs: 1, fat: 10 }, costPerServing: 14, homeMeasure: '2 eggs', rawGrams: 100,
};

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const week = (c: PlanContext, seed = 1, extra = {}) => buildWeek({ ...c, weekStart: MONDAY, ...extra }, createRng(seed));
const mealOn = (days: WeekDay[], day: number, slot: MealType) => days[day]!.meals.find((m) => m.slot === slot && m.kind !== 'side')!;
const ids = (day: WeekDay | undefined) => (day?.meals ?? []).filter((m) => m.kind === 'recipe').map((m) => m.recipeId!);
const ref = (days: WeekDay[], day: number, slot: MealType) => ({ date: days[day]!.date, slot });

describe('swapMeal', () => {
  it('changes only the asked meal, and keeps the input as it was', () => {
    const c = context();
    for (const seed of SEEDS) {
      const { days } = week(c, seed);
      const before = copy(days);
      const result = swapMeal(days, c, ref(days, 2, 'lunch'));
      if (!result.ok) throw new Error(result.reason);
      expect(days).toEqual(before);
      expect(result.replacedRecipeId).toBe(mealOn(before, 2, 'lunch').recipeId);
      expect(mealOn(result.days, 2, 'lunch').recipeId).not.toBe(result.replacedRecipeId);
      for (const slot of ['breakfast', 'snack', 'dinner'] as const) expect(mealOn(result.days, 2, slot)).toEqual(mealOn(before, 2, slot));
      result.days.forEach((day, i) => i !== 2 && expect(day).toEqual(before[i]));
    }
  });

  it('with onlyThisMeal it works next to another dish that is gone, and leaves the rest of the day exactly as it was', () => {
    const c = context();
    const { days } = week(c);
    const gone = mealOn(days, 1, 'dinner').recipeId;
    const without = { ...c, recipes: c.recipes.filter((r) => r.id !== gone) };
    expect(() => swapMeal(days, without, ref(days, 1, 'lunch'))).toThrow(RangeError);
    const result = swapMeal(days, without, ref(days, 1, 'lunch'), [], true);
    if (!result.ok) throw new Error(result.reason);
    const others = (list: WeekDay[]) => list.map((d, i) => d.meals.filter((m) => i !== 1 || m.slot !== 'lunch'));
    expect(others(result.days)).toEqual(others(days));
    expect(mealOn(result.days, 1, 'lunch').recipeId).not.toBe(mealOn(days, 1, 'lunch').recipeId);
  });

  it('keeps the variety rules: not the day before or after, not swapped away, at most twice a week', () => {
    const c = context({ recipes: recipes(5) });
    for (const seed of SEEDS) {
      let { days } = week(c, seed);
      const away: string[] = [];
      for (let i = 0; i < 3; i++) {
        const result = swapMeal(days, c, ref(days, 3, 'dinner'), away);
        if (!result.ok) {
          expect(result.reason).toBe('no_option');
          break;
        }
        away.push(result.replacedRecipeId);
        days = result.days;
        const picked = mealOn(days, 3, 'dinner').recipeId!;
        expect(away).not.toContain(picked);
        expect([...ids(days[2]), ...ids(days[4])]).not.toContain(picked);
        expect(days.flatMap(ids).filter((id) => id === picked).length).toBeLessThanOrEqual(2);
      }
      expect(away.length).toBeGreaterThan(0);
    }
  });

  it('computes the day and the week again', () => {
    const c = context();
    const { days } = week(c);
    const result = swapMeal(days, c, ref(days, 0, 'dinner'));
    if (!result.ok) throw new Error(result.reason);
    const day = result.days[0]!;
    expect(day.totals.kcal).toBe(day.meals.reduce((s, m) => s + m.kcal, 0));
    expect(day.totals.protein).toBeCloseTo(day.meals.reduce((s, m) => s + m.protein, 0), 1);
    expect(result.summary).toEqual(summarizeWeek(result.days, c.profile));
  });

  it('gives the same swap for the same plan', () => {
    const c = context();
    const { days } = week(c);
    expect(swapMeal(days, c, ref(days, 1, 'lunch'))).toEqual(swapMeal(days, c, ref(days, 1, 'lunch')));
  });

  it('never picks a recipe that breaks a hard rule', () => {
    const start = context({ recipes: recipes(3) });
    const { days } = week(start);
    const bad = [
      recipe('x-draft', 'lunch', 680, 60, { status: 'draft' }),
      recipe('x-meat', 'lunch', 680, 60, { dietType: 'nonveg' }),
      recipe('x-nuts', 'lunch', 680, 60, { allergens: ['peanut'] }),
      recipe('x-avoid', 'lunch', 680, 60),
      recipe('x-never', 'lunch', 680, 60),
      recipe('x-dislike', 'lunch', 680, 60),
    ];
    const good = recipe('good', 'lunch', 680, 30);
    const strict = profile({ allergens: ['peanut'], avoidFoodIds: ['f-x-avoid'], neverRecipeIds: ['x-never'], dislikes: [{ recipeId: 'x-dislike', dislikedAt: NOW }] });
    const others = start.recipes.map((r) => r.id).filter((id) => id.startsWith('l'));
    const result = swapMeal(days, context({ recipes: [...start.recipes, ...bad, good], profile: strict }), ref(days, 0, 'lunch'), others);
    if (!result.ok) throw new Error(result.reason);
    expect(mealOn(result.days, 0, 'lunch').recipeId).toBe('good');
  });

  it('says why it cannot swap', () => {
    const c = context();
    const { days } = week(c, 1, { treatMealsPerWeek: 1 });
    const treatDay = days.findIndex((d) => d.meals.some((m) => m.isTreat));
    const treat = days[treatDay]!.meals.find((m) => m.isTreat)!;
    expect(swapMeal(days, c, ref(days, treatDay, treat.slot))).toEqual({ ok: false, reason: 'treat' });
    expect(swapMeal(days, c, { date: '2026-07-01', slot: 'lunch' })).toEqual({ ok: false, reason: 'no_meal' });
    const lunches = c.recipes.filter((r) => r.mealTypes.includes('lunch')).map((r) => r.id);
    const day = treatDay === 0 && treat.slot === 'lunch' ? 1 : 0;
    expect(swapMeal(days, c, ref(days, day, 'lunch'), lunches)).toEqual({ ok: false, reason: 'no_option' });
  });

  it('keeps the treat meal and the pin of the day, and the swapped meal is not pinned', () => {
    const c = context();
    const pins = [{ recipeId: 'd3', weekday: 0, slot: 'dinner' as const }, { recipeId: 'l3', weekday: 0, slot: 'lunch' as const }];
    const { days } = week(c, 2, { pins });
    const result = swapMeal(days, c, ref(days, 0, 'lunch'));
    if (!result.ok) throw new Error(result.reason);
    expect(mealOn(result.days, 0, 'dinner')).toMatchObject({ recipeId: 'd3', isPinned: true });
    expect(mealOn(result.days, 0, 'lunch').isPinned).toBe(false);

    const treats = week(c, 1, { treatMealsPerWeek: 2 }).days;
    const i = treats.findIndex((d) => d.meals.some((m) => m.isTreat));
    const slot = treats[i]!.meals.find((m) => m.kind === 'recipe')!.slot;
    const swapped = swapMeal(treats, c, ref(treats, i, slot));
    if (!swapped.ok) throw new Error(swapped.reason);
    expect(swapped.days[i]!.meals.filter((m) => m.isTreat)).toEqual(treats[i]!.meals.filter((m) => m.isTreat));
    expect(swapped.days[i]!.treatKcal).toBe(treats[i]!.treatKcal);
  });

  it('adds only protein sides that fit the user', () => {
    const low = recipes().map((r) => ({ ...r, dietType: 'vegan' as const, nutrition: { ...r.nutrition, protein: r.nutrition.protein * 0.8 } }));
    const sidesAfterSwap = (overrides: Partial<PlannerProfile>) => {
      const c = context({ recipes: low, sides: [curd, eggs], profile: profile(overrides) });
      const { days } = week(c);
      const result = swapMeal(days, c, ref(days, 0, 'lunch'));
      if (!result.ok) throw new Error(result.reason);
      return result.days[0]!.meals.filter((m) => m.kind === 'side').map((m) => m.recipeId);
    };
    expect(sidesAfterSwap({ dietType: 'veg' })).toEqual(['curd']);
    expect(sidesAfterSwap({ dietType: 'jain' })).toEqual(['curd']);
    expect(sidesAfterSwap({ dietType: 'vegan' })).toEqual([]);
    expect(sidesAfterSwap({ dietType: 'veg', allergens: ['milk'] })).toEqual([]);
    expect(sidesAfterSwap({ dietType: 'egg', allergens: ['milk'] })).toEqual(['egg']);
  });
});

describe('sideFits: the same diet and allergy rules as recipes', () => {
  const diets: Array<[UserDietType, boolean, boolean]> = [
    // diet, curd, eggs
    ['vegan', false, false],
    ['jain', true, false],
    ['veg', true, false],
    ['egg', true, true],
    ['nonveg', true, true],
  ];
  it.each(diets)('%s: curd %s, eggs %s', (dietType, curdOk, eggsOk) => {
    expect(sideFits(curd, profile({ dietType }))).toBe(curdOk);
    expect(sideFits(eggs, profile({ dietType }))).toBe(eggsOk);
  });
  it('an allergy or "I avoid" always wins', () => {
    expect(sideFits(curd, profile({ dietType: 'nonveg', allergens: ['milk'] }))).toBe(false);
    expect(sideFits(eggs, profile({ dietType: 'nonveg', allergens: ['milk'] }))).toBe(true);
    expect(sideFits(eggs, profile({ dietType: 'nonveg', allergens: ['egg'] }))).toBe(false);
    expect(sideFits(eggs, profile({ dietType: 'nonveg', avoidFoodIds: ['f-egg'] }))).toBe(false);
  });
  it('eggs stay out of Jain food even if the row says jainSafe', () => {
    expect(sideFits({ ...eggs, jainSafe: true }, profile({ dietType: 'jain' }))).toBe(false);
  });
});

describe('findOutdatedMeals', () => {
  const c = context();
  const { days } = week(c);
  const lunch = mealOn(days, 0, 'lunch').recipeId!;
  const where = ref(days, 0, 'lunch');

  it('is empty for a fresh plan', () => {
    expect(findOutdatedMeals(days, c)).toEqual([]);
  });
  it('finds a recipe that is gone, not approved, never, avoided or an allergy', () => {
    const changed = (overrides: Partial<PlannerRecipe>) => ({ ...c, recipes: c.recipes.map((r) => (r.id === lunch ? { ...r, ...overrides } : r)) });
    expect(findOutdatedMeals(days, { ...c, recipes: c.recipes.filter((r) => r.id !== lunch) })).toContainEqual(where);
    expect(findOutdatedMeals(days, changed({ status: 'retired' }))).toContainEqual(where);
    expect(findOutdatedMeals(days, { ...changed({ allergens: ['soy'] }), profile: profile({ allergens: ['soy'] }) })).toContainEqual(where);
    expect(findOutdatedMeals(days, { ...c, profile: profile({ neverRecipeIds: [lunch] }) })).toContainEqual(where);
    expect(findOutdatedMeals(days, { ...c, profile: profile({ avoidFoodIds: [`f-${lunch}`] }) })).toContainEqual(where);
  });
  it('leaves out the meal that is being swapped', () => {
    const others = days.slice(1).flatMap(ids);
    const never = { ...c, profile: profile({ neverRecipeIds: [lunch] }) };
    expect(others.includes(lunch) || findOutdatedMeals(days, never, where).length === 0).toBe(true);
    expect(findOutdatedMeals(days.slice(0, 1), never, where)).toEqual([]);
  });
  it('does not count a dislike or a higher price', () => {
    const pricey = { ...c, recipes: c.recipes.map((r) => ({ ...r, costPerServing: 900 })) };
    expect(findOutdatedMeals(days, pricey)).toEqual([]);
    expect(findOutdatedMeals(days, { ...c, profile: profile({ dislikes: [{ recipeId: lunch, dislikedAt: NOW }] }) })).toEqual([]);
  });
  it('finds a protein side that no longer fits', () => {
    const withSide = copy(days.slice(0, 1));
    withSide[0]!.meals.push({ ...withSide[0]!.meals[0]!, slot: 'snack', kind: 'side', recipeId: 'curd' });
    const sides = [curd, eggs];
    expect(findOutdatedMeals(withSide, { ...c, sides })).toEqual([]);
    expect(findOutdatedMeals(withSide, { ...c, sides, profile: profile({ allergens: ['milk'] }) })).toEqual([{ date: MONDAY, slot: 'snack' }]);
    expect(findOutdatedMeals(withSide, { ...c, sides: [] })).toEqual([{ date: MONDAY, slot: 'snack' }]);
  });
});

describe('isNumberWarning', () => {
  it('knows every warning that summarizeWeek makes, and no other', () => {
    const c = context({ profile: profile({ weeklyBudgetInr: 100 }), recipes: recipes(3) });
    const built = week(c);
    const { warnings } = summarizeWeek(built.days, c.profile);
    expect(warnings.length).toBeGreaterThanOrEqual(2);
    expect(warnings.every(isNumberWarning)).toBe(true);
    expect(built.warnings.filter(isNumberWarning)).toEqual(warnings);
    expect(isNumberWarning('A recipe is pinned on two days in a row')).toBe(false);
  });
});

describe('swapMeal: portions of the other meals', () => {
  const portions = (day: WeekDay) => Object.fromEntries(day.meals.filter((m) => m.kind === 'recipe').map((m) => [m.slot, m.portion]));
  // One breakfast, snack and dinner a day are enough here: only day 0 is used.
  const base = recipes().map((r) => (r.mealTypes[0] === 'dinner' ? { ...r, nutrition: { ...r.nutrition, kcal: 460, protein: 24, fat: 13 } } : r));

  it('stay as they are in the plan', () => {
    const c = context({ recipes: base });
    const { days } = week(c);
    const result = swapMeal(days, c, ref(days, 0, 'lunch'));
    if (!result.ok) throw new Error(result.reason);
    const before = portions(days[0]!);
    expect(portions(result.days[0]!)).toMatchObject({ breakfast: before.breakfast, snack: before.snack, dinner: before.dinner });
  });
  it('may change when the day would miss its targets otherwise', () => {
    const c = context({ recipes: base });
    const { days } = week(c);
    // The only other lunch is small, so the other meals must grow.
    const away = c.recipes.filter((r) => r.mealTypes[0] === 'lunch').map((r) => r.id);
    const small = recipe('l-small', 'lunch', 300, 20);
    const result = swapMeal(days, context({ recipes: [...base, small] }), ref(days, 0, 'lunch'), away);
    if (!result.ok) throw new Error(result.reason);
    expect(mealOn(result.days, 0, 'lunch').recipeId).toBe('l-small');
    expect(result.days[0]!.checkPassed).toBe(true);
    expect(portions(result.days[0]!)).not.toMatchObject(portions(days[0]!));
  });
});
