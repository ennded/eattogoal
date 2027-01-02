import { describe, expect, it } from 'vitest';
import type { MealType } from '../schemas/enums.js';
import { buildWeek, type WeekDay } from './buildWeek.js';
import { changeDish } from './changeDay.js';
import { JUICE_GLASS_GRAMS, isDrink, wholeFruitFor } from './drinks.js';
import { createRng } from './rng.js';
import { swapMeal, type PlanContext } from './swapMeal.js';
import type { PlannerRecipe } from './types.js';

// Juice and other drinks. Made-up dishes only.

const MONDAY = '2026-06-15';
const dish = (id: string, mealTypes: MealType[], kcal: number, protein: number, extra: Partial<PlannerRecipe> = {}): PlannerRecipe => ({
  id, name: `Dish ${id}`, ingredients: [{ foodId: `f-${id}`, rawGrams: 100 }], mealTypes, regions: [], styles: [], tags: [], status: 'approved',
  dietType: 'veg', jainSafe: true, allergens: [], costPerServing: 20, serving: { unit: 'glass', quantity: 1 },
  nutrition: { kcal, protein, carbs: Math.round((kcal * 0.55) / 4), fat: Math.round((kcal * 0.25) / 9), fibre: 5 }, ...extra,
});
const ours = ([['b', 'breakfast', 480, 25], ['l', 'lunch', 680, 30], ['s', 'snack', 190, 15], ['d', 'dinner', 580, 30]] as const).flatMap(([p, slot, kcal, protein]) =>
  Array.from({ length: 8 }, (_, i) => dish(`${p}${i + 1}`, [slot], kcal + (i % 3) * 10, protein)),
);
const ALL_MEALS: MealType[] = ['breakfast', 'lunch', 'snack', 'dinner'];
const juice = (id: string, foodId: string, grams = JUICE_GLASS_GRAMS, extra: Partial<PlannerRecipe> = {}) => dish(id, ALL_MEALS, 112, 2, { ingredients: [{ foodId, rawGrams: grams }], tags: ['drink'], byHandOnly: true, ...extra });
const drinks = [
  juice('orange', 'oj'), juice('apple', 'aj'),
  juice('own-half', 'oj', 124, { isOwn: true, byHandOnly: undefined, tags: [], name: 'My morning mix' }),
  dish('lassi', ALL_MEALS, 150, 5, { isOwn: true, name: 'Meethi lassi' }),
];
const all = [...ours, ...drinks];
const context: PlanContext = {
  recipes: all,
  foods: { ...Object.fromEntries(all.map((r) => [`f-${r.id}`, { name: `Plain ${r.id}`, proteinPer100g: 10 }])), oj: { name: 'Orange Juice', proteinPer100g: 0.7 }, aj: { name: 'Apple Juice', proteinPer100g: 0.1 } },
  profile: { dietType: 'veg', allergens: [], avoidFoodIds: [], neverRecipeIds: [], dislikes: [], weeklyBudgetInr: 3500, householdSize: 1 },
  targets: { calories: 2000, protein: 100, fat: 56, carbs: 250 }, calorieFloor: 1200, mainGoal: 'eat_healthy', addOns: [], now: new Date('2026-06-15T09:00:00Z'), likedRecipeIds: ['orange'],
};
const week = () => buildWeek({ ...context, weekStart: MONDAY }, createRng(3)).days;
const add = (days: WeekDay[], id: string, slot: MealType, portion?: number) => changeDish(days, context, { date: MONDAY, slot }, id, 'add', portion);
const added = (days: WeekDay[], id: string, slot: MealType, portion?: number) => {
  const result = add(days, id, slot, portion);
  if (!result.ok) throw new Error(result.reason);
  return result.days;
};

describe('juice', () => {
  it('goes with breakfast or a snack only, and its calories count', () => {
    for (const slot of ['lunch', 'dinner'] as const) expect(add(week(), 'orange', slot)).toMatchObject({ ok: false, reason: 'drink_slot' });
    for (const slot of ['breakfast', 'snack'] as const) expect(added(week(), 'orange', slot)[0]!.totals.kcal).toBe(week()[0]!.totals.kcal + 112);
  });

  it('is at most one glass a day, of all juices together and with own dishes', () => {
    const one = added(week(), 'orange', 'breakfast');
    expect(add(one, 'apple', 'snack')).toMatchObject({ ok: false, reason: 'juice_limit' });
    expect(add(one, 'own-half', 'snack', 1)).toMatchObject({ ok: false, reason: 'juice_limit' });
    expect(add(week(), 'own-half', 'snack', 2).ok).toBe(true);
    // The next day has its own glass.
    expect(changeDish(one, context, { date: '2026-06-16', slot: 'snack' }, 'apple', 'add').ok).toBe(true);
  });

  it('can take the place of another juice', () => {
    const breakfast = { date: MONDAY, slot: 'breakfast' as const };
    const one = changeDish(week(), context, breakfast, 'orange', 'swap');
    if (!one.ok) throw new Error(one.reason);
    const two = changeDish(one.days, context, breakfast, 'apple', 'swap');
    if (!two.ok) throw new Error(two.reason);
    const ids = two.days[0]!.meals.map((m) => m.recipeId);
    expect([ids.includes('apple'), ids.includes('orange')]).toEqual([true, false]);
  });

  it('is never the idea of the planner: not in a new week and not in a one-tap swap', () => {
    for (const seed of [1, 2, 3, 4]) expect(buildWeek({ ...context, weekStart: MONDAY }, createRng(seed)).days.flatMap((d) => d.meals.map((m) => m.recipeId)).filter((id) => id === 'orange' || id === 'apple')).toEqual([]);
    let days = week();
    const seen: string[] = [];
    for (let i = 0; i < 6; i++) {
      const result = swapMeal(days, context, { date: MONDAY, slot: 'snack' }, seen);
      if (!result.ok) break;
      seen.push(result.replacedRecipeId);
      days = result.days;
      expect(days[0]!.meals.some((m) => m.recipeId === 'orange' || m.recipeId === 'apple')).toBe(false);
    }
    expect(seen.length).toBeGreaterThan(2);
  });

  it('knows its whole fruit', () => {
    expect(drinks.map((d) => wholeFruitFor(d, context.foods))).toEqual(['Orange', 'Apple', 'Orange', undefined]);
  });
});

it('smoothies, lassi and chaas follow the same meals', () => {
  for (const name of ['Banana smoothie', 'Meethi lassi', 'Masala chaas']) expect(isDrink(dish('x', ['snack'], 1, 1, { name }), context.foods), name).toBe(true);
  expect(isDrink(dish('x', ['snack'], 1, 1, { name: 'Lauki kadhi' }), context.foods)).toBe(false);
  expect(add(week(), 'lassi', 'dinner', 1)).toMatchObject({ ok: false, reason: 'drink_slot' });
  expect(add(week(), 'lassi', 'snack', 1).ok).toBe(true);
});
