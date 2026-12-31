import { describe, expect, it } from 'vitest';
import { buildGroceryList, sumNeeds, type GroceryList, type ShopItem } from '../grocery/groceryList.js';
import { foodInputSchema } from '../schemas/food.js';
import type { MealType } from '../schemas/enums.js';
import { ENOUGH_FRUIT_GRAMS, addFruit, balanceWeekWithFruit, fruitGramsOfDay } from './addFruit.js';
import { WEEK_CALORIE_TOLERANCE, balanceWeek, weekCalorieGap } from './balanceWeek.js';
import { buildWeek, summarizeWeek, type BuiltWeek, type WeekContext, type WeekDay } from './buildWeek.js';
import { changeDish, dishOptions, removeDish, withMeals } from './changeDay.js';
import { portionOptions } from './portion.js';
import { createRng } from './rng.js';
import { findOutdatedMeals, swapMeal } from './swapMeal.js';
import type { FoodLookup, PlannerProfile, PlannerRecipe } from './types.js';

// Made-up dishes and prices only.
const MONDAY = '2026-06-15';
const SEEDS = [1, 2, 3];
function dish(id: string, mealTypes: MealType[], kcal: number, protein: number, extra: Partial<PlannerRecipe> = {}): PlannerRecipe {
  return {
    id, name: `Dish ${id}`, mealTypes, regions: [], styles: [], tags: [], status: 'approved', dietType: 'veg', jainSafe: true, allergens: [], costPerServing: 20,
    ingredients: [{ foodId: `f-${id}`, rawGrams: 100 }], serving: { unit: 'katori', quantity: 1 },
    nutrition: { kcal, protein, carbs: Math.round((kcal * 0.55) / 4), fat: Math.round((kcal * 0.25) / 9), fibre: 5 }, ...extra,
  };
}
const FRUITS = { guava: [117, 0.78, 'piece'], apple: [149, 0.84, 'piece'], orange: [131, 0.72, 'piece'], papaya: [145, 0.66, 'bowl'], watermelon: [152, 0.53, 'bowl'] } as const;
const fruit = (name: keyof typeof FRUITS, extra: Partial<PlannerRecipe> = {}) =>
  dish(name, ['snack', 'breakfast'], 65, 1, { ingredients: [{ foodId: `f-${name}`, rawGrams: FRUITS[name][0] }], serving: { unit: FRUITS[name][2], quantity: 1 }, nutrition: { kcal: 65, protein: 1, carbs: 15, fat: 0.3, fibre: 3 }, dietType: 'vegan', ...extra });
const fruits = () => (Object.keys(FRUITS) as (keyof typeof FRUITS)[]).map((name) => fruit(name));
const base = () =>
  ([['breakfast', 460, 26], ['lunch', 670, 32], ['snack', 170, 15], ['dinner', 570, 32]] as const).flatMap(([slot, kcal, protein]) => Array.from({ length: 10 }, (_, i) => dish(`${slot[0]}${i}`, [slot], kcal + (i % 3) * 10 - 10, protein)));
function context(extra: PlannerRecipe[] = fruits(), profile: Partial<PlannerProfile> = {}, overrides: Partial<WeekContext> = {}): WeekContext {
  const recipes = [...base(), ...extra];
  const foods: FoodLookup = Object.fromEntries(
    recipes.map((r) => {
      const known = FRUITS[r.id as keyof typeof FRUITS];
      return [`f-${r.id}`, known ? { name: r.id[0]!.toUpperCase() + r.id.slice(1), category: 'fruit' as const, ediblePart: known[1], proteinPer100g: 1 } : { name: `Plain ${r.id}`, proteinPer100g: 10 }];
    }),
  );
  return {
    recipes, foods, profile: { dietType: 'veg', allergens: [], avoidFoodIds: [], neverRecipeIds: [], dislikes: [], weeklyBudgetInr: 5000, householdSize: 1, budgetByList: true, ...profile },
    targets: { calories: 2000, protein: 100, fat: 56, carbs: 250 }, calorieFloor: 1200, mainGoal: 'eat_healthy', addOns: [], now: new Date('2026-06-15T09:00:00Z'), weekStart: MONDAY, ...overrides,
  };
}
const priceWith = (c: WeekContext) => {
  const shop: ShopItem[] = Object.keys(c.foods).map((foodId) => ({ id: foodId, name: foodId, foodIds: [foodId], packSizes: [{ label: '10 g', grams: 10 }], shelfLifeDays: 30, pricePer100g: 10, priceSource: 'mock' }));
  return (days: WeekDay[]): GroceryList => buildGroceryList(sumNeeds(days, { recipes: c.recipes, sides: [], foods: c.foods }, 1).map((n) => ({ ...n, name: n.foodId })), [], shop);
};
const build = (c: WeekContext, seed = 1) => buildWeek(c, createRng(seed));
const fill = (c: WeekContext, first: BuiltWeek, limitInr = 1e6) => addFruit(first, c, { price: priceWith(c), limitInr });
const fruitsOf = (days: WeekDay[]) => days.map((d) => d.meals.filter((m) => m.isAdded).map((m) => m.recipeId!));

describe('addFruit', () => {
  it('one fruit a day next to the snack or breakfast; the dishes and all checks of the day stay', () => {
    const c = context();
    for (const seed of SEEDS) {
      const first = build(c, seed);
      const { week, list } = fill(c, first);
      week.days.forEach((day, i) => {
        const added = day.meals.filter((m) => m.isAdded);
        expect(added).toHaveLength(1);
        expect(['snack', 'breakfast']).toContain(added[0]!.slot);
        expect(fruitGramsOfDay(day, c)).toBeGreaterThanOrEqual(ENOUGH_FRUIT_GRAMS);
        expect(day.failedRules).toEqual(first.days[i]!.failedRules);
        expect(day.meals.filter((m) => !m.isAdded).map((m) => m.recipeId)).toEqual(first.days[i]!.meals.map((m) => m.recipeId));
        expect(day.totals.kcal).toBe(day.meals.reduce((sum, m) => sum + m.kcal, 0));
      });
      expect(week.averages).toEqual(summarizeWeek(week.days, c.profile).averages);
      expect(list).toEqual(priceWith(c)(week.days));
      expect(fill(c, first).week).toEqual(week); // same input, same week
    }
  });

  it('varies the fruit: all five in a week, and never the same one on two days in a row', () => {
    const c = context();
    for (const seed of SEEDS) {
      const ids = fruitsOf(fill(c, build(c, seed)).week.days).flat();
      expect(new Set(ids).size).toBe(5);
      ids.forEach((id, i) => expect(id).not.toBe(ids[i + 1]));
    }
  });

  it('repeats a fruit when it is the only one that fits', () => {
    const c = context([fruit('guava')]);
    expect(fruitsOf(fill(c, build(c)).week.days).flat()).toEqual(Array(7).fill('guava'));
  });

  it('"I avoid", allergy, diet, "never", a recent dislike and a draft always win', () => {
    const c = context([fruit('guava'), fruit('apple', { allergens: ['soy'] }), fruit('orange', { dietType: 'egg' }), fruit('papaya', { status: 'draft' }), fruit('watermelon')], {
      avoidFoodIds: ['f-guava'], allergens: ['soy'], neverRecipeIds: ['watermelon'],
    });
    const first = build(c);
    expect(fill(c, first).week).toBe(first);
    const disliked = context([fruit('guava')], { dislikes: [{ recipeId: 'guava', dislikedAt: '2026-06-10T00:00:00Z' }] });
    expect(fruitsOf(fill(disliked, build(disliked)).week.days).flat()).toEqual([]);
    const avoid = context(fruits(), { avoidFoodIds: ['f-apple'] });
    const ids = fruitsOf(fill(avoid, build(avoid)).week.days).flat();
    expect(ids).toHaveLength(7);
    expect(ids).not.toContain('apple');
  });

  it('stays inside the limit, and adds nothing to a week that is over it', () => {
    const c = context();
    const first = build(c);
    const now = priceWith(c)(first.days).totalCostInr;
    const some = fill(c, first, now + 40);
    expect(some.list.totalCostInr).toBeLessThanOrEqual(now + 40);
    expect(fruitsOf(some.week.days).flat().length).toBeGreaterThan(0);
    expect(fruitsOf(some.week.days).flat().length).toBeLessThan(7);
    expect(fill(c, first, now - 1).week).toBe(first);
  });

  it('a day that has fruit in a dish gets no more', () => {
    const c = context();
    const banana = dish('banana-bowl', ['snack'], 180, 15, { ingredients: [{ foodId: 'f-guava', rawGrams: 100 }, { foodId: 'f-s0', rawGrams: 50 }] });
    const only = { ...c, recipes: [...c.recipes.filter((r) => !/^s\d/.test(r.id)), banana] };
    const { week } = fill(only, build(only));
    for (const day of week.days) if (day.meals.some((m) => m.recipeId === 'banana-bowl')) expect(day.meals.some((m) => m.isAdded)).toBe(false);
  });

  it('the planner never makes fruit the whole breakfast or snack, but a pin stays', () => {
    const c = context();
    for (const seed of SEEDS) expect(build(c, seed).days.flatMap((d) => d.meals).some((m) => m.recipeId! in FRUITS)).toBe(false);
    const pinned = build({ ...c, pins: [{ recipeId: 'guava', weekday: 0, slot: 'snack' }] });
    expect(pinned.days[0]!.meals.find((m) => m.slot === 'snack' && m.kind === 'recipe')?.recipeId).toBe('guava');
  });
});

describe('calories of the week with fruit', () => {
  it.each([1800, 1900, 2000, 2100])('%i kcal: as close as without fruit, or within 3%%', async (calories) => {
    const c = context(fruits(), {}, { targets: { calories, protein: 95, fat: 56, carbs: 240 } });
    const options = { price: priceWith(c), limitInr: 1e6 };
    for (const seed of SEEDS) {
      const first = build(c, seed);
      const gap = (w: BuiltWeek) => Math.abs(weekCalorieGap(w.days, calories));
      const plain = await balanceWeek(first, c, options);
      const { week } = await balanceWeekWithFruit(fill(c, first).week, first, c, options);
      expect(gap(week)).toBeLessThanOrEqual(Math.max(WEEK_CALORIE_TOLERANCE, gap(plain.week)) + 1e-9);
      for (const day of week.days) expect(day.meals.filter((m) => m.isAdded).length).toBeLessThanOrEqual(1);
    }
  });
});

describe('fruit has to come out for the calories of the week', () => {
  it('goes back to the week from before the fruit, with the portions it had then', async () => {
    const c = context();
    const first = build(c);
    const price = priceWith(c);
    // Day 2 as `addFruit` leaves it when it had to make a dish smaller: without the fruit it is short on protein.
    const day = first.days[1]!;
    const lunch = day.meals.find((m) => m.slot === 'lunch')!;
    const small = portionOptions(c.recipes.find((r) => r.id === lunch.recipeId)!, c.foods)[0]!;
    const guava = { ...lunch, slot: 'snack' as const, recipeId: 'guava', name: 'Guava', ...portionOptions(c.recipes.find((r) => r.id === 'guava')!, c.foods)[0]!, isAdded: true };
    const cut = withMeals(c, day, [...day.meals.map((m) => (m === lunch ? { ...m, ...small } : m)), guava]);
    const withFruit = { ...first, days: first.days.map((d, i) => (i === 1 ? cut.day : d)) };
    // Made up: the first week meets the target, the week with fruit is far above it, and no change is tried.
    const low = { ...c, targets: { ...c.targets, calories: Math.round(first.averages.kcal / 1.029) } };
    const heavy = { ...withFruit, days: withFruit.days.map((d, i) => (i === 0 ? { ...d, totals: { ...d.totals, kcal: d.totals.kcal + 900 } } : d)) };
    const options = { price, limitInr: price(first.days).totalCostInr, maxTries: 0 };
    expect((await balanceWeek(heavy, low, options)).stoppedBy).toBe('tries');
    const { week, stoppedBy } = await balanceWeekWithFruit(heavy, first, low, options);
    expect(stoppedBy).toBeNull();
    expect(week.days.map((d) => d.meals.filter((m) => !m.isAdded))).toEqual(first.days.map((d) => d.meals));
    expect(Math.abs(weekCalorieGap(week.days, low.targets.calories))).toBeLessThanOrEqual(WEEK_CALORIE_TOLERANCE);
    for (const d of week.days) expect(d.failedRules).toEqual([]);
  });
});

describe('changing a day with fruit', () => {
  const c = context();
  const { days } = fill(c, build(c)).week;
  const fruitMeal = days[0]!.meals.find((m) => m.isAdded)!;

  it('a swap keeps the fruit, changes the dish and never offers plain fruit as the meal', () => {
    for (const slot of ['breakfast', 'lunch', 'snack', 'dinner'] as const) {
      const result = swapMeal(days, c, { date: MONDAY, slot });
      if (!result.ok) throw new Error(result.reason);
      const day = result.days[0]!;
      expect(day.meals.filter((m) => m.isAdded)).toEqual([fruitMeal]);
      const now = day.meals.find((m) => m.slot === slot && m.kind === 'recipe' && !m.isAdded)!;
      expect(now.recipeId).not.toBe(result.replacedRecipeId);
      expect(now.recipeId! in FRUITS).toBe(false);
      expect(day.failedRules).toEqual([]);
      expect(day.totals.kcal).toBe(day.meals.reduce((sum, m) => sum + m.kcal, 0));
    }
  });

  it('a removed fruit stays removed after swaps and balancing', async () => {
    const removed = removeDish(days, c, { date: MONDAY, slot: fruitMeal.slot }, fruitMeal.recipeId!);
    if (!removed.ok) throw new Error(removed.reason);
    let now = removed.days;
    for (const slot of ['breakfast', 'lunch', 'snack', 'dinner'] as const) {
      const result = swapMeal(now, c, { date: MONDAY, slot });
      if (!result.ok) throw new Error(result.reason);
      now = result.days;
      expect(now[0]!.meals.some((m) => m.isAdded)).toBe(false);
    }
    expect(fruitsOf(now).slice(1)).toEqual(fruitsOf(days).slice(1));
    const week = { ...build(c), days: now };
    const low = { ...c, targets: { ...c.targets, calories: 2150 } };
    const balanced = await balanceWeek(week, low, { price: priceWith(low), limitInr: 1e6 });
    expect(balanced.week.days[0]!.meals.some((m) => m.recipeId! in FRUITS)).toBe(false);
  });

  it('the user can still choose fruit by hand, for a snack and for breakfast', () => {
    const other = Object.keys(FRUITS).find((id) => id !== fruitMeal.recipeId)!; // the one of this day is in the meal already
    for (const slot of ['snack', 'breakfast'] as const) {
      expect(dishOptions(days, c, { date: MONDAY, slot }, 'swap').some((o) => o.recipe.id === other && !o.blocked)).toBe(true);
    }
    expect(dishOptions(days, c, { date: MONDAY, slot: 'lunch' }, 'swap').some((o) => o.recipe.id === other)).toBe(false);
  });

  it('a fruit the user starts to avoid is reported as not fitting', () => {
    const avoid = { ...c, profile: { ...c.profile, avoidFoodIds: [`f-${fruitMeal.recipeId}`] } };
    expect(findOutdatedMeals(days, avoid)).toContainEqual({ date: MONDAY, slot: fruitMeal.slot });
  });
});

describe('a swap when the fruit and the new dish do not go together', () => {
  // Every dish is one whole plate, so no portion can hide the difference. A lean lunch has just enough fat for the day
  // without the fruit, and too little with it: a fruit has calories and hardly any fat.
  const plate = { unit: 'piece', quantity: 1 };
  const LUNCH = { date: MONDAY, slot: 'lunch' as const };
  const start = context();
  const whole = { ...start, recipes: start.recipes.map((r) => ({ ...r, serving: plate, ...(r.id in FRUITS ? {} : { nutrition: { ...r.nutrition, fat: Math.round((r.nutrition.kcal * 0.24) / 9) } }) })) };
  const { days } = fill(whole, build(whole)).week;
  const rest = days[0]!.meals.filter((m) => m.slot !== 'lunch' && !m.isAdded);
  const leanFat = (0.2005 * (rest.reduce((sum, m) => sum + m.kcal, 0) + 670)) / 9 - rest.reduce((sum, m) => sum + m.fat, 0);
  const lean = (id: string) => dish(id, ['lunch'], 670, 32, { serving: plate, nutrition: { kcal: 670, protein: 32, carbs: 118, fat: leanFat, fibre: 5 } });
  const LEAN = Array.from({ length: 6 }, (_, i) => lean(`lean${i}`));
  const lunches = whole.recipes.filter((r) => r.mealTypes.includes('lunch')).map((r) => r.id);
  const withLunches = (...extra: PlannerRecipe[]): WeekContext => ({ ...whole, recipes: [...whole.recipes, ...extra], foods: { ...whole.foods, ...Object.fromEntries(extra.map((r) => [`f-${r.id}`, { name: `Plain ${r.id}`, proteinPer100g: 10 }])) } });
  const fruitOf = (day: WeekDay) => day.meals.filter((m) => m.isAdded);
  const lunchOf = (day: WeekDay) => day.meals.find((m) => m.slot === 'lunch' && m.kind === 'recipe')!.recipeId;
  const must = (result: ReturnType<typeof swapMeal>) => {
    if (!result.ok) throw new Error(result.reason);
    return result.days;
  };

  it('the test dishes are what they should be: a lean lunch passes alone, and fails with the fruit', () => {
    const c = withLunches(...LEAN);
    const day = days[0]!;
    expect([day.checkPassed, fruitOf(day).length]).toEqual([true, 1]);
    const fitted = portionOptions(LEAN[0]!, c.foods);
    expect(fitted).toHaveLength(1);
    const meals = day.meals.map((m) => (m.slot === 'lunch' ? { ...m, recipeId: 'lean0', name: 'Dish lean0', ...fitted[0]! } : m));
    expect(withMeals(c, day, meals).day.failedRules).toEqual(['fat']);
    expect(withMeals(c, day, meals.filter((m) => !m.isAdded)).day.failedRules).toEqual([]);
  });

  it('picks a dish that passes with the fruit, also when many others fail only because of it', () => {
    const c = withLunches(...LEAN, ...LEAN.map((r) => lean(`b${r.id}`)));
    // The good dish comes last for the planner: it was eaten yesterday and it costs more.
    const good = lunches.find((id) => !days.some((d) => d.meals.some((m) => m.recipeId === id)))!;
    const day = must(swapMeal(days, { ...c, recentMeals: [{ recipeId: good, daysAgo: 1 }] }, LUNCH, lunches.filter((id) => id !== good)))[0]!;
    expect(lunchOf(day)).toBe(good);
    expect(fruitOf(day)).toEqual(fruitOf(days[0]!));
    expect(day.failedRules).toEqual([]);
  });

  it('no dish passes with the fruit: only the fruit of that day goes, and the day passes', () => {
    const c = withLunches(...LEAN);
    const after = must(swapMeal(days, c, LUNCH, lunches));
    expect(lunchOf(after[0]!)).toMatch(/^lean/);
    expect(fruitOf(after[0]!)).toEqual([]);
    expect(after[0]!.failedRules).toEqual([]);
    expect(after.slice(1)).toEqual(days.slice(1));
    // It never comes back with a later swap.
    expect(fruitOf(must(swapMeal(after, c, { date: MONDAY, slot: 'dinner' }))[0]!)).toEqual([]);
  });

  it('the same when only this meal may change, but the fruit of a meal that is over stays', () => {
    const c = withLunches(...LEAN);
    expect(fruitOf(must(swapMeal(days, c, LUNCH, lunches, true))[0]!)).toEqual([]);
    expect(fruitOf(must(swapMeal(days, { ...c, fruitStaysIn: [fruitOf(days[0]!)[0]!.slot] }, LUNCH, lunches, true))[0]!)).toEqual(fruitOf(days[0]!));
  });

  it('the same for a dish the user picks from the list, and the list shows the day as it will be', () => {
    const c = withLunches(...LEAN);
    const option = dishOptions(days, c, LUNCH, 'swap').find((o) => o.recipe.id === 'lean0')!;
    expect([option.blocked, option.withoutFruit, option.misses]).toEqual([null, true, 0]);
    const picked = changeDish(days, c, LUNCH, 'lean0', 'swap');
    if (!picked.ok) throw new Error(picked.reason);
    expect(picked.days[0]).toEqual(option.day);
    expect(fruitOf(picked.days[0]!)).toEqual([]);
    const good = dishOptions(days, c, LUNCH, 'swap').find((o) => lunches.includes(o.recipe.id) && !o.blocked)!;
    expect([good.withoutFruit, fruitOf(good.day).length]).toEqual([false, 1]);
  });

  it('allergy, diet and "I avoid" win over keeping the fruit', () => {
    const passes = (id: string, extra: Partial<PlannerRecipe>) => dish(id, ['lunch'], 670, 32, { serving: plate, ...extra });
    const strict = { ...whole.profile, allergens: ['peanut' as const], avoidFoodIds: ['f-avoided'] };
    const c = { ...withLunches(...LEAN, passes('peanut', { allergens: ['peanut'] }), passes('meat', { dietType: 'nonveg' }), passes('avoided', {})), profile: strict };
    const day = must(swapMeal(days, c, LUNCH, lunches))[0]!;
    expect(lunchOf(day)).toMatch(/^lean/);
    expect([fruitOf(day), day.failedRules]).toEqual([[], []]);
  });
});

describe('amounts', () => {
  const { recipes, foods } = context();
  const measures = (id: string) => portionOptions(recipes.find((r) => r.id === id)!, foods).map((o) => o.homeMeasure);
  it('are shown in simple words with the grams to eat, and pieces stay whole', () => {
    expect(measures('guava')).toEqual(['1 guava (117 g to eat)']);
    expect(measures('orange')).toEqual(['1 orange (131 g to eat)']);
    expect(measures('papaya')).toEqual(['¾ bowl papaya (109 g to eat)', '1 bowl papaya (145 g to eat)', '1¼ bowl papaya (181 g to eat)', '1½ bowl papaya (218 g to eat)']);
  });

  it('the grocery list has the weight with peel, and one piece in the shop for one piece to eat', () => {
    const meal = (recipeId: string) => ({ slot: 'snack' as const, kind: 'recipe' as const, recipeId, portion: 1 });
    const buy = (id: string, people: number) => sumNeeds([{ meals: [meal(id)] }], { recipes, sides: [], foods }, people)[0]!.grams;
    expect([buy('guava', 1), buy('papaya', 1), buy('s0', 1)]).toEqual([150, 219.7, 100]);
    const pieces: Record<string, number> = { guava: 150, apple: 178, orange: 182 };
    for (const [id, grams] of Object.entries(pieces)) {
      const shop: ShopItem[] = [{ id, name: id, foodIds: [id], packSizes: [{ label: '1 piece', grams }], shelfLifeDays: 5, pricePer100g: 10, priceSource: 'mock' }];
      for (const people of [1, 2, 4, 7]) expect(buildGroceryList([{ foodId: id, name: id, grams: buy(id, people) }], [], shop).items[0]!.packs).toEqual([{ label: '1 piece', grams, count: people }]);
    }
  });

  it('the edible part is above 0 and at most 1, and may be missing', () => {
    const food = { name: 'Guava', category: 'fruit', per100g: { kcal: 68, protein: 2.55, carbs: 14.32, fat: 0.95, fibre: 5.4 }, dietType: 'vegan' };
    const ok = (ediblePart?: number) => foodInputSchema.safeParse({ ...food, ...(ediblePart === undefined ? {} : { ediblePart }) }).success;
    expect([ok(), ok(1), ok(0.01), ok(0), ok(-0.5), ok(1.01)]).toEqual([true, true, true, false, false, false]);
  });
});
