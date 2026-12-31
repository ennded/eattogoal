import { describe, expect, it } from 'vitest';
import { mealNeeds } from '../grocery/groceryList.js';
import type { Allergen, MealSideId, MealType, UserDietType } from '../schemas/enums.js';
import { buildWeek, type WeekDay } from './buildWeek.js';
import { changeDish, dishOptions } from './changeDay.js';
import { MEAL_SIDES, isOtherVersion, mealName, pairMeal, recipeOfMeal } from './pairMeal.js';
import { createRng } from './rng.js';
import { findOutdatedMeals, swapMeal, type PlanContext } from './swapMeal.js';
import type { FoodLookup, MealSide, PlannerProfile, PlannerRecipe } from './types.js';

// Mock dishes and numbers.
const NOW = new Date('2026-06-15T09:00:00Z');
const MONDAY = '2026-06-15';
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

const side = (id: MealSideId, foodIds: string[], kcal: number, protein: number, extra: Partial<MealSide> = {}): MealSide => {
  const { foods, ...rest } = MEAL_SIDES[id];
  return {
    id, ...rest, ingredients: foods.map((f, i) => ({ foodId: foodIds[i]!, rawGrams: f.rawGrams })), dietType: 'vegan', jainSafe: true, allergens: [],
    nutrition: { kcal, protein, carbs: 40, fat: 1, fibre: 5 }, costPerServing: 3, ...extra,
  };
};
const SIDES: MealSide[] = [
  side('bhakri', ['jowar'], 210, 6),
  side('poli', ['atta'], 204, 8, { allergens: ['gluten'] }),
  side('roti', ['atta'], 204, 8, { allergens: ['gluten'] }),
  side('rice', ['rice'], 219, 4.3),
  side('dal', ['toor', 'oil'], 129, 6.5),
  side('curd', ['curd'], 90, 5.3, { dietType: 'veg', allergens: ['milk'] }),
];
const FOODS: FoodLookup = {
  jowar: { name: 'Jowar Flour', category: 'grain', proteinPer100g: 10 }, atta: { name: 'Wheat Flour (Atta)', category: 'grain', proteinPer100g: 13 },
  rice: { name: 'Rice', category: 'grain', proteinPer100g: 7 }, toor: { name: 'Toor Dal', category: 'pulse', proteinPer100g: 22 },
  oil: { name: 'Sunflower Oil', category: 'fat_oil', proteinPer100g: 0 }, curd: { name: 'Curd', category: 'dairy', proteinPer100g: 3.5 },
  veg: { name: 'Capsicum', category: 'vegetable', proteinPer100g: 1 }, chana: { name: 'Chana Dal', category: 'pulse', proteinPer100g: 20 },
  peanuts: { name: 'Peanuts', category: 'nuts_seeds', proteinPer100g: 25 },
};
function dish(id: string, extra: Partial<PlannerRecipe> = {}): PlannerRecipe {
  return {
    id, name: `Dish ${id}`, ingredients: [{ foodId: 'veg', rawGrams: 100 }], mealTypes: ['lunch', 'dinner'], regions: [], styles: [], tags: [], status: 'approved',
    dietType: 'vegan', jainSafe: true, allergens: [], costPerServing: 10, serving: { unit: 'bowl', quantity: 1 },
    nutrition: { kcal: 200, protein: 10, carbs: 20, fat: 5, fibre: 4 }, ...extra,
  };
}
const user = (extra: Partial<PlannerProfile> = {}): PlannerProfile => ({
  dietType: 'veg', allergens: [], avoidFoodIds: [], neverRecipeIds: [], dislikes: [], weeklyBudgetInr: 3500, householdSize: 1, ...extra,
});
const pair = (d: PlannerRecipe, extra: Partial<PlannerProfile> = {}) => pairMeal(d, SIDES, user(extra), FOODS);
/** Little protein: 1 g in 130 kcal. */
const LOW = { nutrition: { kcal: 130, protein: 1, carbs: 20, fat: 5, fibre: 4 } };

describe('pairMeal: the first side', () => {
  it('counts every part in the numbers, the cost, the foods and the allergens', () => {
    const meal = pair(dish('bhaji', { name: 'Tomato Bhaji (Tomato)', mainSide: 'poli', allergens: ['peanut'] }));
    expect(meal).toMatchObject({
      id: 'bhaji', name: 'Tomato Bhaji with 2 poli', sides: ['poli'], allergens: ['gluten', 'peanut'], costPerServing: 13,
      nutrition: { kcal: 404, protein: 18, carbs: 60, fat: 6, fibre: 9 },
      ingredients: [{ foodId: 'veg', rawGrams: 100 }, { foodId: 'atta', rawGrams: 60 }],
    });
    expect(mealName(meal, 1.5)).toBe('Tomato Bhaji with 3 poli');
  });

  it('a dish without a side stays exactly as it is', () => {
    const poha = dish('poha', { mealTypes: ['breakfast'] });
    expect(pair(poha)).toBe(poha);
  });

  it.each([
    ['roti', ['gluten'], [], ['bhakri']], ['poli', ['gluten'], [], ['bhakri']], ['roti', ['gluten'], ['jowar'], ['rice']], ['rice', ['gluten'], [], ['rice']],
    ['bhakri', [], ['jowar'], ['rice']], ['rice', [], ['rice'], ['bhakri']],
  ] as const)('%s with allergy %j and avoiding %j: %j', (mainSide, allergens, avoidFoodIds, expected) => {
    const meal = pair(dish('x', { mainSide }), { allergens: [...allergens] as Allergen[], avoidFoodIds: [...avoidFoodIds] });
    expect(meal.sides).toEqual(expected);
    if (allergens.length > 0) expect(meal.allergens).not.toContain('gluten');
  });

  it('when no side is allowed the meal keeps its own side, so the allergy still blocks it', () => {
    const meal = pair(dish('x', { mainSide: 'roti' }), { allergens: ['gluten'], avoidFoodIds: ['jowar', 'rice'] });
    expect(meal.sides).toEqual(['roti']);
    expect(meal.allergens).toContain('gluten');
  });
});

describe('pairMeal: the second side', () => {
  const chana = { ingredients: [{ foodId: 'chana', rawGrams: 30 }] };
  it.each<[string, Partial<PlannerRecipe>, Partial<PlannerProfile>, MealSideId[]]>([
    ['enough protein: none', {}, {}, ['rice']],
    ['a sabzi gets dal', LOW, {}, ['rice', 'dal']],
    ['a dal dish gets curd', { ...LOW, ...chana }, {}, ['rice', 'curd']],
    ['vegan: dal, not curd', { ...LOW, ...chana }, { dietType: 'vegan' }, ['rice', 'dal']],
    ['milk allergy: dal, not curd', { ...LOW, ...chana }, { allergens: ['milk'] }, ['rice', 'dal']],
    ['Jain: never curd next to dal', { ...LOW, ...chana }, { dietType: 'jain' }, ['rice', 'dal']],
    ['avoids toor dal: curd', LOW, { avoidFoodIds: ['toor'] }, ['rice', 'curd']],
    ['nothing fits: one side', LOW, { dietType: 'vegan', avoidFoodIds: ['toor'] }, ['rice']],
  ])('%s', (_, extra, profile, expected) => {
    const meal = pair(dish('x', { mainSide: 'rice', ...extra }), profile);
    expect(meal.sides).toEqual(expected);
    if (profile.dietType === 'jain') expect(meal.jainSafe).toBe(true);
  });

  it('a dish that is also a breakfast has bread only: bhakri for a gluten allergy, and never dal or curd', () => {
    const usal = dish('usal', { mainSide: 'poli', mealTypes: ['breakfast', 'lunch', 'dinner'], ...LOW, ...chana });
    expect(pair(usal)).toMatchObject({ sides: ['poli'], mealTypes: ['breakfast', 'lunch', 'dinner'] });
    expect(pair(usal, { allergens: ['gluten'] })).toMatchObject({ sides: ['bhakri'], mealTypes: ['breakfast', 'lunch', 'dinner'], allergens: [] });
    // Only rice is left: not a breakfast then.
    expect(pair(usal, { allergens: ['gluten'], avoidFoodIds: ['jowar'] })).toMatchObject({ sides: ['rice'], mealTypes: ['lunch', 'dinner'] });
  });

  it('the dal is marked as our own amount', () => {
    expect(MEAL_SIDES.dal).toMatchObject({ ownAmount: true, foods: [{ foodName: 'Toor Dal', rawGrams: 30 }, { foodName: 'Sunflower Oil', rawGrams: 3 }] });
    expect(Object.values(MEAL_SIDES).filter((s) => s.ownAmount)).toHaveLength(1);
  });
});

describe('saved meals', () => {
  const plain = dish('x', { mainSide: 'roti' });
  const context = { recipes: [pair(plain, { allergens: ['gluten'] })], mealSides: SIDES, foods: FOODS };
  it('are read with the sides they were saved with, also after the profile changed', () => {
    expect(context.recipes[0]!.sides).toEqual(['bhakri']);
    expect(recipeOfMeal({ recipeId: 'x', sides: ['roti'] }, context)).toMatchObject({ sides: ['roti'], allergens: ['gluten'] });
    expect(recipeOfMeal({ recipeId: 'x', sides: ['bhakri'] }, context)).toBe(context.recipes[0]);
  });
  it('without sides (an older plan) are the dish alone, and a missing side is not guessed', () => {
    expect(recipeOfMeal({ recipeId: 'x' }, context)).toEqual(plain);
    expect(recipeOfMeal({ recipeId: 'x', sides: ['curd'] }, { ...context, mealSides: [] })).toBeUndefined();
  });
  it('groceries count the saved sides, and skip optional foods', () => {
    const recipes = [pair(dish('x', { mainSide: 'rice', ingredients: [{ foodId: 'veg', rawGrams: 100 }, { foodId: 'peanuts', rawGrams: 0 }] }))];
    const meal = { slot: 'lunch' as const, kind: 'recipe' as const, recipeId: 'x', portion: 1.5 };
    const needs = (sides?: MealSideId[]) => mealNeeds([{ ...meal, ...(sides ? { sides } : {}) }], { recipes, sides: [], mealSides: SIDES }, 2);
    const total = (list: ReturnType<typeof needs>) => Object.fromEntries(list.map((n) => [n.foodId, n.grams]));
    expect(total(needs())).toEqual({ veg: 300 });
    expect(total(needs(['rice', 'dal']))).toEqual({ veg: 300, rice: 180, toor: 90, oil: 9 });
    expect(() => mealNeeds([{ ...meal, sides: ['rice'] }], { recipes, sides: [] }, 1)).toThrow(RangeError);
  });
});

describe('weeks, swaps and changes', () => {
  const full = (id: string, slot: MealType, kcal: number, protein: number, extra: Partial<PlannerRecipe> = {}) =>
    dish(id, { mealTypes: [slot], nutrition: { kcal, protein, carbs: Math.round((kcal * 0.55) / 4), fat: Math.round((kcal * 0.25) / 9), fibre: 5 }, ...extra });
  const many = (n: number, make: (i: number) => PlannerRecipe) => Array.from({ length: n }, (_, i) => make(i + 1));
  function context(diet: UserDietType = 'veg', profile: Partial<PlannerProfile> = {}): PlanContext {
    const mine = user({ dietType: diet, ...profile });
    const dishes = [
      ...many(7, (i) => full(`b${i}`, 'breakfast', 480, 25)), ...many(7, (i) => full(`s${i}`, 'snack', 190, 15)), ...many(7, (i) => full(`d${i}`, 'dinner', 580, 30)),
      ...many(6, (i) => full(`l${i}`, 'lunch', 440, 24, { mainSide: 'roti' })),
      full('rajma-ours', 'lunch', 680, 30, { sameDish: 'rajma' }), full('rajma-curd', 'lunch', 680, 30, { sameDish: 'rajma' }),
      full('rajma-real', 'lunch', 440, 24, { sameDish: 'rajma', fromSource: true, mainSide: 'rice' }),
    ];
    return {
      recipes: dishes.map((d) => pairMeal(d, SIDES, mine, FOODS)), mealSides: SIDES, foods: FOODS, profile: mine, targets: { calories: 2000, protein: 100, fat: 56, carbs: 250 },
      calorieFloor: 1200, mainGoal: 'eat_healthy', addOns: [], now: NOW,
    };
  }
  const week = (c: PlanContext, seed: number, extra = {}) => buildWeek({ ...c, weekStart: MONDAY, ...extra }, createRng(seed));
  const lunchOf = (day: WeekDay) => day.meals.find((m) => m.slot === 'lunch' && m.kind === 'recipe' && !m.isAdded)!;
  const idsOf = (days: WeekDay[]) => days.flatMap((d) => d.meals).map((m) => m.recipeId!);
  const versions = (days: WeekDay[]) => [idsOf(days).includes('rajma-real'), idsOf(days).some((id) => id === 'rajma-ours' || id === 'rajma-curd')];

  it('a planned meal saves its sides and shows them in its name; other meals have none', () => {
    const meals = week(context(), 1).days.flatMap((d) => d.meals);
    const lunch = meals.find((m) => m.recipeId?.startsWith('l'))!;
    expect(lunch.sides).toEqual(['roti']);
    expect(lunch.name).toMatch(/^Dish l\d with \d roti$/);
    expect(meals.filter((m) => m.slot === 'breakfast' || m.slot === 'snack').some((m) => m.sides)).toBe(false);
  });

  it('two versions of a dish are never in one week, and each one gets its turn', () => {
    const seen = SEEDS.map((seed) => versions(week(context(), seed).days));
    expect(seen.filter(([real, ours]) => real && ours)).toEqual([]);
    expect(seen.some(([real]) => real)).toBe(true);
    expect(seen.some(([, ours]) => ours)).toBe(true);
  });

  it('a pinned version wins, and pinning both leaves one out with a warning', () => {
    for (const seed of SEEDS) {
      const { days } = week(context(), seed, { pins: [{ recipeId: 'rajma-real', slot: 'lunch', weekday: 2 }] });
      expect(versions(days)).toEqual([true, false]);
    }
    const both = week(context(), 1, { pins: [{ recipeId: 'rajma-real', slot: 'lunch', weekday: 2 }, { recipeId: 'rajma-ours', slot: 'lunch', weekday: 5 }] });
    expect(versions(both.days)).toEqual([true, false]);
    expect(both.warnings.join()).toContain('another version of this dish');
  });

  it('the other version is not swapped in, chosen or added, also in place of the first one', () => {
    const c = context();
    const { days } = week(c, 1, { pins: [{ recipeId: 'rajma-real', slot: 'lunch', weekday: 2 }] });
    const pinnedDay = days.find((d) => lunchOf(d).recipeId === 'rajma-real')!;
    for (const day of [pinnedDay, days.find((d) => d !== pinnedDay)!]) {
      const ref = { date: day.date, slot: 'lunch' as const };
      for (const change of ['swap', 'add'] as const) expect(changeDish(days, c, ref, 'rajma-ours', change)).toMatchObject({ ok: false, reason: 'same_dish' });
      let now = days;
      for (let i = 0; i < 5; i++) {
        const result = swapMeal(now, c, ref);
        if (!result.ok) break;
        now = result.days;
        const [real, ours] = versions(now);
        expect(real && ours).toBe(false);
      }
    }
    const options = dishOptions(days, c, { date: days[0]!.date, slot: 'lunch' }, 'swap');
    expect(JSON.stringify(options)).toContain('same_dish');
    expect(isOtherVersion({ id: 'a', sameDish: 'rajma' }, { id: 'b', sameDish: 'rajma' })).toBe(false); // both ours: as before
  });

  it('a swap brings the sides of the new dish, and an added dish comes alone', () => {
    const c = context();
    const { days } = week(c, 1);
    const ref = { date: days[0]!.date, slot: 'lunch' as const };
    const other = ['l1', 'l2', 'l3', 'l4', 'l5', 'l6'].find((id) => !idsOf(days).includes(id)) ?? 'l1';
    const swapped = changeDish(days, c, ref, other, 'swap');
    if (!swapped.ok) throw new Error(swapped.reason);
    expect(lunchOf(swapped.days[0]!)).toMatchObject({ recipeId: other, sides: ['roti'] });
    const dinner = { date: days[0]!.date, slot: 'dinner' as const };
    const added = changeDish(days, c, dinner, other, 'add');
    if (!added.ok) throw new Error(added.reason);
    const meal = added.days[0]!.meals.find((m) => m.isAdded)!;
    expect(meal).toMatchObject({ recipeId: other, name: `Dish ${other}`, kcal: 440 });
    expect(meal.sides).toBeUndefined();
  });

  it('a new allergy finds the saved meals whose SIDE has it, and an older plan without sides still works', () => {
    const { days } = week(context(), 1);
    const withRoti = days.flatMap((d) => d.meals.filter((m) => m.sides?.includes('roti')).map((m) => `${d.date} ${m.slot}`));
    expect(withRoti.length).toBeGreaterThan(0);
    const gluten = context('veg', { allergens: ['gluten'] });
    expect(findOutdatedMeals(days, gluten).map((m) => `${m.date} ${m.slot}`)).toEqual(withRoti);
    const old = days.map((d) => ({ ...d, meals: d.meals.map(({ sides: _sides, ...m }) => m) }));
    expect(findOutdatedMeals(old, gluten)).toEqual([]);
    expect(swapMeal(old, context(), { date: old[0]!.date, slot: 'lunch' }).ok).toBe(true);
  });
});
