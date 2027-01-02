import { describe, expect, it } from 'vitest';
import type { MealType } from '../schemas/enums.js';
import { buildWeek, type WeekDay } from './buildWeek.js';
import { usableFruits } from './addFruit.js';
import { changeDish, dishOptions, isAddedFruit } from './changeDay.js';
import { rejectReason } from './filter.js';
import { WEEK_SEEDS, makeWeek } from './makeWeek.js';
import { createRng } from './rng.js';
import { findOutdatedMeals, swapMeal, type MealRef, type PlanContext } from './swapMeal.js';
import type { PlannerRecipe } from './types.js';

// The user's own dish: only the user puts it in a meal. Made-up dishes only.

const MONDAY = '2026-06-15';
const dish = (id: string, slot: MealType, kcal: number, protein: number, extra: Partial<PlannerRecipe> = {}): PlannerRecipe => ({
  id, name: `Dish ${id}`, ingredients: [{ foodId: `f-${id}`, rawGrams: 100 }], mealTypes: [slot], regions: [], styles: [], tags: [], status: 'approved',
  dietType: 'veg', jainSafe: true, allergens: [], costPerServing: 20, serving: { unit: 'katori', quantity: 1 },
  nutrition: { kcal, protein, carbs: Math.round((kcal * 0.55) / 4), fat: Math.round((kcal * 0.25) / 9), fibre: 5 }, ...extra,
});
const ours = ([['b', 'breakfast', 480, 25], ['l', 'lunch', 680, 30], ['s', 'snack', 190, 15], ['d', 'dinner', 580, 30]] as const).flatMap(([p, slot, kcal, protein]) =>
  Array.from({ length: 8 }, (_, i) => dish(`${p}${i + 1}`, slot, kcal + (i % 3) * 10, protein)),
);
// The best lunch there is, and liked, so the planner would love to pick it.
const own = dish('own', 'lunch', 680, 45, { isOwn: true, costPerServing: 1, name: 'Palak paratha', serving: { unit: 'serving', quantity: 1 } });
const fruit = dish('ownfruit', 'snack', 60, 1, { isOwn: true });
const all = [...ours, own, fruit];
const context: PlanContext = {
  recipes: all,
  foods: Object.fromEntries(all.map((r) => [`f-${r.id}`, { name: `Plain ${r.id}`, proteinPer100g: 10, ...(r === fruit ? { category: 'fruit' as const } : {}) }])),
  profile: { dietType: 'veg', allergens: [], avoidFoodIds: [], neverRecipeIds: [], dislikes: [], weeklyBudgetInr: 3500, householdSize: 1 },
  targets: { calories: 2000, protein: 100, fat: 56, carbs: 250 }, calorieFloor: 1200, mainGoal: 'eat_healthy', addOns: [], now: new Date('2026-06-15T09:00:00Z'), likedRecipeIds: ['own'],
};
const idsIn = (days: WeekDay[]) => days.flatMap((d) => d.meals.map((m) => m.recipeId));
const lunch = { date: MONDAY, slot: 'lunch' as const };
const week = () => buildWeek({ ...context, weekStart: MONDAY }, createRng(3)).days;
const put = (change: 'swap' | 'add', portion?: number, ref: MealRef = lunch, id = 'own') => {
  const result = changeDish(week(), context, ref, id, change, portion);
  if (!result.ok) throw new Error(result.reason);
  return result.days;
};

describe('the planner leaves own dishes alone', () => {
  it('never in a new week, with its budget, fruit and balancing, and not as a pin', async () => {
    const weekContext = { ...context, weekStart: MONDAY, pins: [{ recipeId: 'own', weekday: 0, slot: 'lunch' as const }] };
    for (const seed of [1, 2, 3]) {
      const made = await makeWeek({ context: weekContext, seeds: Array.from({ length: WEEK_SEEDS }, (_, i) => seed * 100 + i), rest: [], foods: {}, shop: { pantry: [], items: [] } });
      if (!made.ok) throw new Error(made.reason);
      expect(idsIn(made.week.days)).not.toContain('own');
      expect(idsIn(made.week.days)).not.toContain('ownfruit');
    }
    expect(usableFruits(weekContext)).toEqual([]);
    expect(rejectReason(own, context.profile, 'lunch', { now: context.now, slotCalorieShare: 1 })).toBe('own_dish');
  });

  it('never as a one-tap swap', () => {
    let days = week();
    const seen: string[] = [];
    for (let i = 0; i < 6; i++) {
      const result = swapMeal(days, context, lunch, seen);
      if (!result.ok) break;
      seen.push(result.replacedRecipeId);
      days = result.days;
      expect(idsIn(days)).not.toContain('own');
    }
    expect(seen.length).toBeGreaterThan(2);
  });
});

describe('the user puts an own dish in a meal', () => {
  it.each([0.5, 1, 1.5, 2])('with the portion the user chose: %s', (portion) => {
    for (const change of ['swap', 'add'] as const) {
      const days = put(change, portion);
      expect(days[0]!.meals.find((m) => m.recipeId === 'own')).toMatchObject({ isOwn: true, portion, homeMeasure: { 0.5: '½ serving', 1: '1 serving', 1.5: '1½ servings', 2: '2 servings' }[portion], kcal: 680 * portion, isNewRecipe: false });
      expect(findOutdatedMeals(days, context)).toEqual([]);
    }
    expect(put('add', portion)[0]!.totals.kcal).toBe(week()[0]!.totals.kcal + 680 * portion);
  });

  it('a recipe of ours keeps its own portions', () => {
    const pick = dishOptions(week(), context, lunch, 'add', ours.filter((r) => r.id === 'l8'), 2)[0]!;
    expect(pick.fitted.portion).toBe(1);
  });

  it('a one-tap swap of another meal keeps the own dish and its portion', () => {
    const days = put('swap', 1.5);
    const result = swapMeal(days, context, { date: MONDAY, slot: 'dinner' });
    if (!result.ok) throw new Error(result.reason);
    expect(result.days[0]!.meals.find((m) => m.slot === 'lunch')).toEqual(days[0]!.meals.find((m) => m.slot === 'lunch'));
  });

  it('an own fruit dish is not taken out like a fruit of the planner', () => {
    const added = put('add', 1, { date: MONDAY, slot: 'snack' }, 'ownfruit')[0]!.meals.find((m) => m.recipeId === 'ownfruit')!;
    expect(isAddedFruit(added, context)).toBe(false);
  });

  it('an older version that is hidden stays fine in the plan, but cannot be chosen again', () => {
    const days = put('swap');
    const later = { ...context, recipes: context.recipes.map((r) => (r.id === 'own' ? { ...r, hidden: true } : r)) };
    expect(findOutdatedMeals(days, later)).toEqual([]);
    expect(changeDish(week(), later, lunch, 'own', 'swap')).toEqual({ ok: false, reason: 'no_dish' });
  });
});
