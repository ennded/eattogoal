import { describe, expect, it } from 'vitest';
import type { ShopItem } from '../grocery/groceryList.js';
import type { MealType } from '../schemas/enums.js';
import { weekCalorieGap, WEEK_CALORIE_TOLERANCE } from './balanceWeek.js';
import type { WeekContext, WeekDay } from './buildWeek.js';
import { WEEK_SEEDS, makeWeek } from './makeWeek.js';
import { SOYA_LIMITS } from './soya.js';
import type { FoodLookup, PlannerProfile, PlannerRecipe } from './types.js';
import { WANTED_TIMES, timesInWeek, wantedLine } from './wantedFoods.js';

// "Foods I want" in a new week. Made-up dishes and prices only.

const MONDAY = '2026-06-15';
function dish(id: string, slot: MealType, kcal: number, protein: number, extra: Partial<PlannerRecipe> = {}): PlannerRecipe {
  return {
    id, name: `Dish ${id}`, mealTypes: [slot], regions: [], styles: [], tags: [], status: 'approved', dietType: 'veg', jainSafe: true, allergens: [], costPerServing: 20,
    ingredients: [{ foodId: `f-${id}`, rawGrams: 100 }], serving: { unit: 'katori', quantity: 1 },
    nutrition: { kcal, protein, carbs: Math.round((kcal * 0.55) / 4), fat: Math.round((kcal * 0.25) / 9), fibre: 5 }, ...extra,
  };
}
const base = () =>
  ([['breakfast', 460, 26], ['lunch', 670, 32], ['snack', 170, 15], ['dinner', 570, 32]] as const).flatMap(([slot, kcal, protein]) =>
    Array.from({ length: 10 }, (_, i) => dish(`${slot[0]}${i}`, slot, kcal + (i % 3) * 10 - 10, protein)),
  );
const withFood = (foodId: string, id: string, slot: MealType, kcal: number, protein: number, extra: Partial<PlannerRecipe> = {}) =>
  dish(id, slot, kcal, protein, { ingredients: [{ foodId, rawGrams: 40 }], onlyIfPicked: foodId, ...extra });
const oats = () => [withFood('oats', 'masala-oats', 'breakfast', 455, 26, { allergens: ['gluten'] }), withFood('oats', 'overnight-oats', 'breakfast', 465, 26, { allergens: ['gluten', 'milk'] })];

function context(extra: PlannerRecipe[], wantFoodIds?: string[], profile: Partial<PlannerProfile> = {}): WeekContext {
  const recipes = [...base(), ...extra];
  const foods: FoodLookup = Object.fromEntries(recipes.flatMap((r) => r.ingredients.map((i) => [i.foodId, { name: `Plain ${i.foodId}`, proteinPer100g: 10 }])));
  return {
    recipes, foods, profile: { dietType: 'veg', allergens: [], avoidFoodIds: [], neverRecipeIds: [], dislikes: [], weeklyBudgetInr: 5000, householdSize: 1, budgetByList: true, ...profile },
    targets: { calories: 2000, protein: 100, fat: 56, carbs: 250 }, calorieFloor: 1200, mainGoal: 'eat_healthy', addOns: [], now: new Date('2026-06-15T09:00:00Z'), weekStart: MONDAY,
    ...(wantFoodIds ? { wantFoodIds } : {}),
  };
}
async function make(c: WeekContext, seed = 1, prices: Record<string, number> = {}) {
  const items: ShopItem[] = Object.keys(c.foods).map((id) => ({ id, name: id, foodIds: [id], packSizes: [{ label: '10 g', grams: 10 }], shelfLifeDays: 30, pricePer100g: prices[id] ?? 10, priceSource: 'mock' }));
  const made = await makeWeek({ context: c, seeds: Array.from({ length: WEEK_SEEDS }, (_, i) => seed * 100 + i), rest: [], foods: {}, shop: { pantry: [], items } });
  if (!made.ok) throw new Error(made.reason);
  return made;
}
const idsIn = (days: WeekDay[]) => days.flatMap((d) => d.meals.map((m) => m.recipeId));

describe('a picked food', () => {
  it.each([1, 2, 3])('is in the week 2 to 4 times, and the week is as good as without it (seed %s)', async (seed) => {
    const c = context(oats(), ['oats']);
    const [plain, made] = [await make(context(oats()), seed), await make(c, seed)];
    const times = timesInWeek('oats', made.week.days, c.recipes);
    expect(times).toBeGreaterThanOrEqual(WANTED_TIMES.min);
    expect(times).toBeLessThanOrEqual(WANTED_TIMES.max);
    expect(made.wanted).toEqual([{ foodId: 'oats', times, why: null }]);
    expect(made.week.days.filter((d) => !d.checkPassed).length).toBeLessThanOrEqual(plain.week.days.filter((d) => !d.checkPassed).length);
    expect(Math.abs(weekCalorieGap(made.week.days, 2000))).toBeLessThanOrEqual(Math.max(WEEK_CALORIE_TOLERANCE, Math.abs(weekCalorieGap(plain.week.days, 2000))) + 1e-6);
    expect(made.listInr).toBeLessThanOrEqual(5000);
    // The user did not pin it, so it does not look pinned.
    expect(made.week.days.flatMap((d) => d.meals).some((m) => m.isPinned)).toBe(false);
  });

  it('never comes twice on one day', async () => {
    const made = await make(context([...oats(), withFood('oats', 'oats-snack', 'snack', 170, 15)], ['oats']));
    for (const d of made.week.days) expect(d.meals.filter((m) => /oats/.test(m.recipeId ?? '')).length).toBeLessThanOrEqual(1);
  });
});

describe('no picks', () => {
  it.each([1, 2, 3])('the week is the same as when the special dishes do not exist (seed %s)', async (seed) => {
    const today = await make(context([]), seed);
    for (const c of [context(oats()), context(oats(), [])]) {
      const made = await make(c, seed);
      expect(made.week).toEqual(today.week);
      expect(made.listInr).toBe(today.listInr);
      expect(made.wanted).toBeUndefined();
    }
  });
});

describe('a picked food that does not fit', () => {
  const plainWeek = async (extra: PlannerRecipe[], profile: Partial<PlannerProfile> = {}) => (await make(context(extra, undefined, profile))).week;

  it.each<[string, Partial<PlannerProfile>]>([
    ['an allergy', { allergens: ['gluten'] }],
    ['the diet', { dietType: 'vegan' }],
    ['"I avoid"', { avoidFoodIds: ['oats'] }],
  ])('%s always wins', async (_name, profile) => {
    const c = context(oats(), ['oats'], profile);
    if (profile.dietType) c.recipes = c.recipes.map((r) => (r.onlyIfPicked ? r : { ...r, dietType: 'vegan' as const }));
    const made = await make(c);
    expect(idsIn(made.week.days).some((id) => /oats/.test(id ?? ''))).toBe(false);
    expect(made.wanted).toEqual([{ foodId: 'oats', times: 0, why: 'safety' }]);
    expect(wantedLine('Oats', made.wanted![0]!)).toBe('Oats did not fit this week: it does not fit your diet, allergies or foods to avoid.');
  });

  it('the budget wins', async () => {
    const plain = await make(context(oats()));
    const budget = Math.ceil(plain.listInr) + 20;
    const made = await make(context(oats(), ['oats'], { weeklyBudgetInr: budget }), 1, { oats: 2000 });
    expect(made.listInr).toBeLessThanOrEqual(budget);
    expect(made.wanted).toEqual([{ foodId: 'oats', times: 0, why: 'budget' }]);
    expect(wantedLine('Oats', made.wanted![0]!)).toMatch(/would go over your budget\.$/);
  });

  it('calories and macros win', async () => {
    const heavy = [withFood('cake', 'cake', 'breakfast', 1500, 3)];
    const made = await make(context(heavy, ['cake']));
    expect(made.week.days).toEqual((await plainWeek(heavy)).days);
    expect(made.wanted![0]).toMatchObject({ times: 0 });
    expect(['targets', 'no_dish', 'room']).toContain(made.wanted![0]!.why);
  });

  it('no dish for it', async () => {
    const made = await make(context([], ['quinoa']));
    expect(made.wanted).toEqual([{ foodId: 'quinoa', times: 0, why: 'no_dish' }]);
  });

  it('does not keep another picked food out', async () => {
    const made = await make(context([...oats(), withFood('cake', 'cake', 'breakfast', 1500, 3)], ['cake', 'oats']));
    expect(made.wanted!.map((w) => [w.foodId, w.why === null])).toEqual([['cake', false], ['oats', true]]);
  });
});

it('soya limits hold for picked tofu', async () => {
  const tofu = [1, 2, 3].flatMap((i) => [withFood('tofu', `tofu-l${i}`, 'lunch', 670, 32, { allergens: ['soy'] }), withFood('tofu', `tofu-d${i}`, 'dinner', 570, 32, { allergens: ['soy'] })]);
  for (const seed of [1, 2, 3]) {
    const c = context(tofu, ['tofu']);
    const made = await make(c, seed);
    const days = made.week.days.map((d) => d.meals.filter((m) => /tofu/.test(m.recipeId ?? '')).length);
    expect(Math.max(...days)).toBeLessThanOrEqual(SOYA_LIMITS.maxMainMealsPerDay);
    expect(days.filter(Boolean).length).toBeLessThanOrEqual(SOYA_LIMITS.maxDaysPerWeek);
    expect(made.wanted![0]!.why).toBeNull();
  }
});
