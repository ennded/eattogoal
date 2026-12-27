import { afterEach, describe, expect, it } from 'vitest';
import type { MealType } from '../schemas/enums.js';
import { buildWeek, type WeekContext, type WeekDay } from './buildWeek.js';
import { createRng } from './rng.js';
import { SOYA_LIMITS, hasSoya, soyaPortionFits, soyaProblems, soyaProtein } from './soya.js';
import { swapMeal } from './swapMeal.js';
import type { FoodLookup, PlannerRecipe, ProteinSide } from './types.js';

const NOW = new Date('2026-06-15T09:00:00Z');
const MONDAY = '2026-06-15';
const SEEDS = [1, 2, 3, 4, 5, 6];
const FOODS: FoodLookup = { soya: { name: 'Soya Chunks', proteinPer100g: 50 }, dal: { name: 'Toor Dal', category: 'pulse', proteinPer100g: 22 }, curd: { name: 'Curd', proteinPer100g: 4 }, rice: { name: 'Rice', proteinPer100g: 7 } };

function recipe(id: string, slot: MealType, kcal: number, protein: number, foodId: string, rawGrams: number, extra: Partial<PlannerRecipe> = {}): PlannerRecipe {
  return {
    id, name: `Dish ${id}`, ingredients: [{ foodId, rawGrams }], mealTypes: [slot], regions: [], styles: [], tags: [], status: 'approved', dietType: 'veg', jainSafe: true,
    allergens: foodId === 'soya' ? ['soy'] : [], costPerServing: 20, serving: { unit: 'bowl', quantity: 1 },
    nutrition: { kcal, protein, carbs: Math.round((kcal * 0.55) / 4), fat: Math.round((kcal * 0.25) / 9), fibre: 5 }, ...extra,
  };
}

/** Every slot has soya dishes with much more protein than the others, so the planner would like soya everywhere. */
function recipes(): PlannerRecipe[] {
  const list: PlannerRecipe[] = [];
  for (const [prefix, slot, kcal, protein] of [['b', 'breakfast', 480, 25], ['l', 'lunch', 680, 30], ['s', 'snack', 190, 13], ['d', 'dinner', 580, 30]] as const) {
    for (let i = 1; i <= 10; i++) {
      list.push(recipe(`${prefix}${i}`, slot, kcal + (i % 3) * 10 - 10, protein, 'rice', 100));
      list.push(recipe(`${prefix}soya${i}`, slot, kcal + (i % 3) * 10 - 10, protein + 8, 'soya', slot === 'snack' ? 15 : 50));
    }
  }
  return list;
}

const context = (extra: Partial<WeekContext> = {}): WeekContext => ({
  recipes: recipes(), foods: FOODS, targets: { calories: 2000, protein: 105, fat: 56, carbs: 250 }, calorieFloor: 1200, mainGoal: 'eat_healthy', addOns: [], now: NOW, weekStart: MONDAY,
  profile: { dietType: 'veg', allergens: [], avoidFoodIds: [], neverRecipeIds: [], dislikes: [], weeklyBudgetInr: 3500, householdSize: 1 }, ...extra,
});
const isSoya = (id: string | null) => id?.includes('soya') ?? false;
const soyaMeals = (day: WeekDay) => day.meals.filter((m) => m.kind === 'recipe' && isSoya(m.recipeId));
const problems = (days: WeekDay[], c: WeekContext) => soyaProblems(days, c.recipes, c.foods);

const LIMITS = { ...SOYA_LIMITS };
afterEach(() => Object.assign(SOYA_LIMITS, LIMITS));

describe('SOYA_LIMITS', () => {
  it('are the agreed ones: 1 main meal and 1 small snack a day, on 5 days a week', () => {
    expect(SOYA_LIMITS).toEqual({ maxMainMealsPerDay: 1, maxSnacksPerDay: 1, maxSnackSoyaProteinG: 10, maxDaysPerWeek: 5 });
  });

  it('a week keeps all of them, although soya dishes score higher', () => {
    for (const seed of SEEDS) {
      const c = context();
      const { days } = buildWeek(c, createRng(seed));
      expect(problems(days, c), `seed ${seed}`).toEqual([]);
      expect(days.filter((d) => soyaMeals(d).length > 0).length).toBeLessThanOrEqual(5);
      expect(days.some((d) => soyaMeals(d).length > 0), 'soya is still used').toBe(true);
      for (const day of days) expect(soyaMeals(day).filter((m) => m.slot !== 'snack').length).toBeLessThanOrEqual(1);
    }
  });

  it('a dietitian can change them in one place', () => {
    const c = context();
    Object.assign(SOYA_LIMITS, { maxDaysPerWeek: 2 });
    for (const seed of SEEDS) expect(buildWeek(c, createRng(seed)).days.filter((d) => soyaMeals(d).length > 0).length).toBeLessThanOrEqual(2);
    Object.assign(SOYA_LIMITS, { maxDaysPerWeek: 7, maxMainMealsPerDay: 0, maxSnacksPerDay: 0 });
    for (const seed of SEEDS) expect(buildWeek(c, createRng(seed)).days.flatMap(soyaMeals)).toEqual([]);
  });

  it('leaves a slot empty instead of breaking a limit when there is only soya', () => {
    const c = context({ recipes: recipes().filter((r) => hasSoya(r)) });
    expect(problems(buildWeek(c, createRng(1)).days, c)).toEqual([]);
  });

  it('pins cannot go around them', () => {
    const c = context({ pins: [
      ...[0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ recipeId: `lsoya${weekday + 1}`, weekday, slot: 'lunch' as const })),
      { recipeId: 'dsoya1', weekday: 2, slot: 'dinner' as const },
    ] });
    const week = buildWeek(c, createRng(1));
    expect(problems(week.days, c)).toEqual([]);
    expect(week.warnings.filter((w) => w.includes('too much soya'))).toHaveLength(3); // the second pin of one day, and two days too many
  });
});

describe('a soya snack', () => {
  const snack = recipe('x', 'snack', 150, 16, 'soya', 30);
  it('is small: at most 10 g of soya protein in the portion on the plan', () => {
    expect(soyaProtein(snack, FOODS)).toBe(15);
    expect(soyaPortionFits(snack, 'snack', 1, FOODS)).toBe(false);
    expect(soyaPortionFits(snack, 'snack', 0.5, FOODS)).toBe(true);
    expect(soyaPortionFits(snack, 'lunch', 2, FOODS)).toBe(true); // main meals have no size limit
  });

  it('is found by the allergen, so soya hidden in a dish counts too', () => {
    expect(hasSoya({ allergens: ['milk', 'soy'] })).toBe(true);
    expect(hasSoya({ allergens: ['milk'] })).toBe(false);
  });
});

describe('soyaProblems', () => {
  const day = (date: string, ...meals: [MealType, string, number?][]) => ({ date, meals: meals.map(([slot, recipeId, portion = 1]) => ({ slot, kind: 'recipe', recipeId, portion })) });
  it('names each broken limit', () => {
    const list = recipes();
    expect(soyaProblems([day('mon', ['lunch', 'lsoya1'], ['dinner', 'dsoya1'])], list, FOODS)).toEqual(['mon: 2 main meals with soya']);
    expect(soyaProblems([day('mon', ['snack', 'ssoya1', 2])], list, FOODS)).toEqual(['mon: the soya snack is too big']);
    expect(soyaProblems(['a', 'b', 'c', 'd', 'e', 'f'].map((d) => day(d, ['lunch', 'lsoya1'])), list, FOODS)).toEqual(['soya on 6 days']);
    expect(soyaProblems([day('mon', ['lunch', 'lsoya1'], ['snack', 'ssoya1'])], list, FOODS)).toEqual([]);
  });
});

describe('swaps', () => {
  it('never add soya above the limits', () => {
    const c = context();
    for (const seed of SEEDS) {
      let { days } = buildWeek(c, createRng(seed));
      for (const slot of ['breakfast', 'lunch', 'snack', 'dinner'] as const) {
        for (let d = 0; d < 7; d++) {
          const result = swapMeal(days, c, { date: days[d]!.date, slot });
          if (!result.ok) continue;
          days = result.days;
          expect(problems(days, c), `seed ${seed} day ${d} ${slot}`).toEqual([]);
        }
      }
    }
  });

  it('an older plan with too much soya can still be swapped, and does not get more', () => {
    Object.assign(SOYA_LIMITS, { maxDaysPerWeek: 7, maxMainMealsPerDay: 3 });
    const c = context({ pins: [{ recipeId: 'lsoya1', weekday: 0, slot: 'lunch' }, { recipeId: 'dsoya1', weekday: 0, slot: 'dinner' }] });
    const { days } = buildWeek(c, createRng(1));
    Object.assign(SOYA_LIMITS, LIMITS);
    const result = swapMeal(days, c, { date: MONDAY, slot: 'breakfast' });
    if (!result.ok) throw new Error(result.reason);
    expect(isSoya(result.days[0]!.meals.find((m) => m.slot === 'breakfast')!.recipeId)).toBe(false);
  });
});

describe('Jain: curd as a side', () => {
  const curd: ProteinSide = { id: 'curd', name: 'Dahi (Curd)', dietType: 'veg', jainSafe: true, allergens: ['milk'], foodIds: ['curd'], rawGrams: 150, nutrition: { kcal: 90, protein: 11, carbs: 7, fat: 3 }, costPerServing: 10, homeMeasure: '1 katori curd' };
  const weekFor = (dietType: 'jain' | 'veg', seed: number) => {
    const noSoya = recipes().filter((r) => !hasSoya(r)).map((r) => (r.mealTypes[0] === 'snack' ? { ...r, ingredients: [{ foodId: 'dal', rawGrams: 40 }] } : r));
    const base = context({ recipes: noSoya, sides: [curd], targets: { calories: 2000, protein: 118, fat: 56, carbs: 250 } });
    return buildWeek({ ...base, profile: { ...base.profile, dietType } }, createRng(seed)).days.flatMap((d) => d.meals).filter((m) => m.kind === 'side');
  };
  it('is not added to a snack with dal, but veg users still get it', () => {
    for (const seed of SEEDS) expect(weekFor('jain', seed)).toEqual([]);
    expect(SEEDS.flatMap((seed) => weekFor('veg', seed)).length).toBeGreaterThan(0);
  });
});
