import { describe, expect, it } from 'vitest';
import { mealSplit } from '../nutrition/mealSplit.js';
import type { MealType } from '../schemas/enums.js';
import { BUDGET_WARNING } from './buildDay.js';
import { MAX_TREATS_PER_DAY, VARIETY_WARNING, WEEK_DAYS, buildWeek, isNumberWarning, type BuiltWeek, type WeekContext } from './buildWeek.js';
import { createRng } from './rng.js';
import type { FoodLookup, PlannerProfile, PlannerRecipe } from './types.js';

const NOW = new Date('2026-06-15T09:00:00Z');
const MONDAY = '2026-06-15';
const TARGETS = { calories: 2000, protein: 100, fat: 56, carbs: 250 };
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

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

/** 10 recipes for each slot. About 1930 kcal and 100 g protein a day, split like mealSplit (25/30/15/30% of protein). Lunches: 5 paneer, 5 dal. */
function fixture(): { recipes: PlannerRecipe[]; foods: FoodLookup } {
  const recipes: PlannerRecipe[] = [];
  const foods: FoodLookup = {};
  const add = (prefix: string, slot: MealType, count: number, kcal: number, protein: number) => {
    for (let i = 1; i <= count; i++) {
      const id = `${prefix}${i}`;
      recipes.push(recipe(id, slot, kcal + (i % 3) * 10 - 10, protein));
      foods[`f-${id}`] = { name: slot === 'lunch' ? (i <= 5 ? 'Paneer' : 'Toor dal') : `Plain ${id}`, proteinPer100g: 10 };
    }
  };
  add('b', 'breakfast', 10, 480, 25);
  add('l', 'lunch', 10, 680, 30);
  add('s', 'snack', 10, 190, 15);
  add('d', 'dinner', 10, 580, 30);
  return { recipes, foods };
}

function profile(overrides: Partial<PlannerProfile> = {}): PlannerProfile {
  return { dietType: 'veg', allergens: [], avoidFoodIds: [], neverRecipeIds: [], dislikes: [], weeklyBudgetInr: 3500, householdSize: 1, ...overrides };
}

function context(overrides: Partial<WeekContext> = {}, base = fixture()): WeekContext {
  return {
    recipes: base.recipes,
    profile: profile(),
    targets: TARGETS,
    calorieFloor: 1200,
    mainGoal: 'eat_healthy',
    addOns: [],
    foods: base.foods,
    now: NOW,
    weekStart: MONDAY,
    ...overrides,
  };
}

const recipeIds = (week: BuiltWeek) => week.days.flatMap((d) => d.meals.filter((m) => m.kind === 'recipe').map((m) => m.recipeId!));
const counts = (ids: string[]) => ids.reduce<Record<string, number>>((acc, id) => ({ ...acc, [id]: (acc[id] ?? 0) + 1 }), {});
const mealOn = (week: BuiltWeek, day: number, slot: MealType) => week.days[day]!.meals.find((m) => m.slot === slot && m.kind !== 'side');

describe('buildWeek: shape', () => {
  const week = buildWeek(context(), createRng(1));

  it('returns 7 days with consecutive dates and weekdays', () => {
    expect(week.days).toHaveLength(WEEK_DAYS);
    expect(week.days.map((d) => d.date)).toEqual(['2026-06-15', '2026-06-16', '2026-06-17', '2026-06-18', '2026-06-19', '2026-06-20', '2026-06-21']);
    expect(week.days.map((d) => d.weekday)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
  it('fills every slot of every day and passes checkPlan', () => {
    for (const day of week.days) {
      expect(day.meals.map((m) => m.slot)).toEqual(['breakfast', 'lunch', 'snack', 'dinner']);
      expect(day.checkPassed).toBe(true);
    }
    expect(week.warnings).toEqual([]);
  });
  it('starts on any weekday (a Wednesday start gives weekdays 2,3,4,5,6,0,1)', () => {
    const wed = buildWeek(context({ weekStart: '2026-06-17' }), createRng(1));
    expect(wed.days.map((d) => d.weekday)).toEqual([2, 3, 4, 5, 6, 0, 1]);
  });
  it('gives the same week for the same seed', () => {
    expect(buildWeek(context(), createRng(7))).toEqual(buildWeek(context(), createRng(7)));
  });
  it('rejects a bad weekStart', () => {
    expect(() => buildWeek(context({ weekStart: 'next monday' }), createRng(1))).toThrow(RangeError);
  });
  it('computes the weekly averages from the days', () => {
    const mean = (pick: (d: (typeof week.days)[number]) => number) => week.days.reduce((s, d) => s + pick(d), 0) / 7;
    expect(week.averages.kcal).toBe(Math.round(mean((d) => d.totals.kcal)));
    expect(week.averages.protein).toBeCloseTo(mean((d) => d.totals.protein), 1);
    expect(week.averages.costInr).toBeCloseTo(mean((d) => d.totals.costInr), 1);
    expect(week.averages.treatKcal).toBe(0);
  });
});

describe('buildWeek: variety', () => {
  it('uses a recipe at most 2 times a week and never on back-to-back days (many seeds)', () => {
    for (const seed of SEEDS) {
      const week = buildWeek(context({ likedRecipeIds: ['l1', 'b2'] }), createRng(seed));
      for (const n of Object.values(counts(recipeIds(week)))) expect(n).toBeLessThanOrEqual(2);
      for (let d = 0; d < 6; d++) {
        const today = week.days[d]!.meals.filter((m) => m.kind === 'recipe').map((m) => m.recipeId);
        const tomorrow = week.days[d + 1]!.meals.filter((m) => m.kind === 'recipe').map((m) => m.recipeId);
        expect(today.filter((id) => tomorrow.includes(id))).toEqual([]);
      }
    }
  });
  it('uses a recipe only once when there are enough recipes and it is not liked', () => {
    for (const seed of SEEDS) {
      const week = buildWeek(context(), createRng(seed));
      for (const n of Object.values(counts(recipeIds(week)))) expect(n).toBe(1);
    }
  });
  it('lets a liked recipe appear up to 2 times', () => {
    let twice = 0;
    for (const seed of SEEDS) {
      const week = buildWeek(context({ likedRecipeIds: ['l1'] }), createRng(seed));
      const n = counts(recipeIds(week))['l1'] ?? 0;
      expect(n).toBeLessThanOrEqual(2);
      expect(n).toBeGreaterThanOrEqual(1);
      if (n === 2) twice += 1;
    }
    expect(twice).toBeGreaterThan(0);
  });
  it('rotates the main protein source: both paneer and dal lunches in the week', () => {
    for (const seed of SEEDS) {
      const week = buildWeek(context(), createRng(seed));
      const lunches = week.days.map((d) => mealOn(week, week.days.indexOf(d), 'lunch')!.recipeId!);
      const paneer = lunches.filter((id) => Number(id.slice(1)) <= 5).length;
      expect(paneer).toBeGreaterThanOrEqual(2);
      expect(7 - paneer).toBeGreaterThanOrEqual(2);
    }
  });
  it('uses what was eaten recently less (eaten yesterday is avoided early in the week)', () => {
    const recent = [{ recipeId: 'b1', daysAgo: 1 }];
    let usedEarly = 0;
    for (const seed of SEEDS) {
      const week = buildWeek(context({ recentMeals: recent }), createRng(seed));
      if (mealOn(week, 0, 'breakfast')!.recipeId === 'b1') usedEarly += 1;
    }
    expect(usedEarly).toBeLessThan(SEEDS.length / 2);
  });
});

describe('buildWeek: pins', () => {
  it('puts a pinned recipe on its weekday and slot, and uses it only once', () => {
    for (const seed of SEEDS) {
      const week = buildWeek(context({ pins: [{ recipeId: 'd3', weekday: 2, slot: 'dinner' }] }), createRng(seed));
      const meal = mealOn(week, 2, 'dinner')!;
      expect(meal.recipeId).toBe('d3');
      expect(meal.isPinned).toBe(true);
      expect(counts(recipeIds(week))['d3']).toBe(1);
      expect(week.days.flatMap((d) => d.meals).filter((m) => m.isPinned)).toHaveLength(1);
    }
  });
  it('maps the weekday to the right day of a week that starts on Wednesday', () => {
    const week = buildWeek(context({ weekStart: '2026-06-17', pins: [{ recipeId: 'b3', weekday: 0, slot: 'breakfast' }] }), createRng(2));
    expect(week.days[5]!.weekday).toBe(0);
    expect(mealOn(week, 5, 'breakfast')!.recipeId).toBe('b3');
  });
  it('keeps the pinned recipe off the days next to it', () => {
    for (const seed of SEEDS) {
      const week = buildWeek(context({ pins: [{ recipeId: 'l5', weekday: 3, slot: 'lunch' }] }), createRng(seed));
      expect(week.days[2]!.meals.map((m) => m.recipeId)).not.toContain('l5');
      expect(week.days[4]!.meals.map((m) => m.recipeId)).not.toContain('l5');
    }
  });
  it('leaves out a pin that no longer fits (allergy) and warns', () => {
    const base = fixture();
    base.recipes = base.recipes.map((r) => (r.id === 'd3' ? { ...r, allergens: ['peanut' as const] } : r));
    const week = buildWeek(context({ profile: profile({ allergens: ['peanut'] }), pins: [{ recipeId: 'd3', weekday: 1, slot: 'dinner' }] }, base), createRng(1));
    expect(recipeIds(week)).not.toContain('d3');
    expect(week.warnings.some((w) => w.includes('Pinned Dish d3 on Tuesday was left out'))).toBe(true);
  });
  it('warns about a pin it cannot find, two pins on one meal, a recipe pinned 3 times, and back-to-back pins', () => {
    const week = buildWeek(
      context({
        pins: [
          { recipeId: 'ghost', weekday: 0, slot: 'lunch' },
          { recipeId: 'd1', weekday: 1, slot: 'dinner' },
          { recipeId: 'd2', weekday: 1, slot: 'dinner' },
          { recipeId: 'd1', weekday: 2, slot: 'dinner' },
          { recipeId: 'd1', weekday: 5, slot: 'dinner' },
          { recipeId: 'd4', weekday: 9, slot: 'dinner' }, // not a weekday: ignored
        ],
      }),
      createRng(3),
    );
    expect(week.warnings).toContain('A pinned recipe could not be found, so it was left out');
    expect(week.warnings).toContain('Two pins use Tuesday dinner, so only the first was kept');
    expect(week.warnings).toContain('Dish d1 is pinned 3 times, more than twice a week');
    expect(week.warnings).toContain('A recipe is pinned on two days in a row');
    expect(mealOn(week, 1, 'dinner')!.recipeId).toBe('d1');
  });
});

describe('buildWeek: treat meals', () => {
  const slotKcal = mealSplit(TARGETS);
  it('leaves exactly treatMealsPerWeek slots as treats, with the calories noted', () => {
    for (const seed of SEEDS) {
      const week = buildWeek(context({ treatMealsPerWeek: 3 }), createRng(seed));
      const treats = week.days.flatMap((d) => d.meals.filter((m) => m.isTreat));
      expect(treats).toHaveLength(3);
      expect(week.treatCount).toBe(3);
      for (const t of treats) {
        expect(t.kind).toBe('treat');
        expect(t.recipeId).toBeNull();
        expect(t.kcal).toBe(slotKcal[t.slot].calories);
      }
      expect(week.averages.treatKcal).toBe(Math.round(treats.reduce((s, t) => s + t.kcal, 0) / 7));
    }
  });
  it('spreads treats over different days', () => {
    for (const seed of SEEDS) {
      const week = buildWeek(context({ treatMealsPerWeek: 3 }), createRng(seed));
      const days = week.days.filter((d) => d.meals.some((m) => m.isTreat));
      expect(days).toHaveLength(3);
    }
  });
  it('takes the treat out of the day targets, so the other meals still pass checkPlan', () => {
    for (const seed of SEEDS) {
      const week = buildWeek(context({ treatMealsPerWeek: 4 }), createRng(seed));
      for (const day of week.days) expect(day.checkPassed).toBe(true);
      for (const day of week.days.filter((d) => d.treatKcal > 0)) expect(day.totals.kcal).toBeLessThan(TARGETS.calories - day.treatKcal + 250);
    }
  });
  it('never puts a treat where a pin is', () => {
    for (const seed of SEEDS) {
      const week = buildWeek(context({ treatMealsPerWeek: 6, pins: [{ recipeId: 'd2', weekday: 4, slot: 'dinner' }] }), createRng(seed));
      expect(mealOn(week, 4, 'dinner')!.recipeId).toBe('d2');
    }
  });
  it('allows at most 2 treats a day and warns when you ask for too many', () => {
    const week = buildWeek(context({ treatMealsPerWeek: 40 }), createRng(1));
    expect(week.treatCount).toBe(WEEK_DAYS * MAX_TREATS_PER_DAY);
    for (const day of week.days) expect(day.meals.filter((m) => m.isTreat).length).toBeLessThanOrEqual(MAX_TREATS_PER_DAY);
    expect(week.warnings.some((w) => w.startsWith('Only 14 treat meals fit'))).toBe(true);
  });
  it('treats 0 or a negative number as none', () => {
    expect(buildWeek(context({ treatMealsPerWeek: -2 }), createRng(1)).treatCount).toBe(0);
  });
});

describe('buildWeek: new to you', () => {
  const never = new Set(['b9', 'b10', 'l9', 'l10', 's9', 's10', 'd9', 'd10']);
  const eaten = fixture().recipes.map((r) => r.id).filter((id) => !never.has(id));

  it('makes about 1 in 5 meals a recipe the user has never eaten', () => {
    for (const seed of SEEDS) {
      const week = buildWeek(context({ eatenRecipeIds: eaten }), createRng(seed));
      expect(week.newMealCount).toBeGreaterThanOrEqual(3);
      expect(week.newMealCount).toBeLessThanOrEqual(8);
      for (const meal of week.days.flatMap((d) => d.meals)) {
        if (meal.kind !== 'recipe') continue;
        expect(meal.isNewRecipe).toBe(never.has(meal.recipeId!));
      }
    }
  });
  it('picks new recipes that look like liked ones (shared ingredients)', () => {
    const base = fixture();
    base.recipes = base.recipes.map((r) => (r.id === 'l1' || r.id === 'l9' ? { ...r, ingredients: [...r.ingredients, { foodId: 'f-shared', rawGrams: 50 }] } : r));
    let checked = 0;
    for (const seed of SEEDS) {
      const week = buildWeek(context({ eatenRecipeIds: eaten, likedRecipeIds: ['l1'] }, base), createRng(seed));
      const newLunches = week.days.map((d, i) => mealOn(week, i, 'lunch')!).filter((m) => m.isNewRecipe);
      if (newLunches.length > 0) {
        expect(newLunches[0]!.recipeId).toBe('l9');
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
  it('picks new recipes that share a style with liked ones when no ingredient is shared', () => {
    const base = fixture();
    base.recipes = base.recipes.map((r) => (r.id === 'd1' || r.id === 'd9' ? { ...r, styles: ['modern' as const] } : r));
    let checked = 0;
    for (const seed of SEEDS) {
      const week = buildWeek(context({ eatenRecipeIds: eaten, likedRecipeIds: ['d1'] }, base), createRng(seed));
      const newDinners = week.days.map((d, i) => mealOn(week, i, 'dinner')!).filter((m) => m.isNewRecipe);
      if (newDinners.length > 0) {
        expect(newDinners[0]!.recipeId).toBe('d9');
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
  it('has no "new" label for a user with no history', () => {
    for (const seed of SEEDS) {
      const week = buildWeek(context(), createRng(seed));
      expect(week.newMealCount).toBe(0);
      expect(week.days.flatMap((d) => d.meals).some((m) => m.isNewRecipe)).toBe(false);
    }
  });
  it('warns when there are no new recipes to show', () => {
    const week = buildWeek(context({ eatenRecipeIds: fixture().recipes.map((r) => r.id) }), createRng(1));
    expect(week.newMealCount).toBe(0);
    expect(week.warnings).toContain('Not enough new recipes to show you something new in every 5th meal');
  });
  it('never makes a pin or treat cell a new-to-you cell', () => {
    const week = buildWeek(context({ eatenRecipeIds: eaten, treatMealsPerWeek: 3, pins: [{ recipeId: 'b1', weekday: 0, slot: 'breakfast' }] }), createRng(2));
    expect(mealOn(week, 0, 'breakfast')!.recipeId).toBe('b1');
    expect(week.days.flatMap((d) => d.meals).filter((m) => m.isTreat && m.isNewRecipe)).toEqual([]);
  });
});

describe('buildWeek: too few recipes', () => {
  const few = () => {
    const base = fixture();
    return { recipes: base.recipes.filter((r) => ['b1', 'l1', 's1', 'd1'].includes(r.id)), foods: base.foods };
  };
  it('warns and returns what it can, without crashing', () => {
    const week = buildWeek(context({}, few()), createRng(1));
    expect(week.days).toHaveLength(7);
    expect(week.warnings).toContain(VARIETY_WARNING);
    expect(week.warnings).toContain('Not enough recipes to fill every meal on Tuesday');
    expect(week.days[1]!.meals).toEqual([]);
    expect(week.days[0]!.meals).toHaveLength(4);
  });
  it('still keeps the rules: at most 2 a week, never back to back', () => {
    const week = buildWeek(context({}, few()), createRng(1));
    for (const n of Object.values(counts(recipeIds(week)))) expect(n).toBeLessThanOrEqual(2);
    for (let d = 0; d < 6; d++) {
      const today = week.days[d]!.meals.map((m) => m.recipeId);
      expect(week.days[d + 1]!.meals.filter((m) => today.includes(m.recipeId))).toEqual([]);
    }
  });
  it('repeats a recipe twice (with a warning) when it is the only way to fill the week', () => {
    const week = buildWeek(context({}, few()), createRng(1));
    expect(counts(recipeIds(week))['l1']).toBe(2);
  });
  it('handles no recipes at all', () => {
    const week = buildWeek(context({ recipes: [] }), createRng(1));
    expect(week.days).toHaveLength(7);
    expect(week.days.every((d) => d.meals.length === 0)).toBe(true);
    expect(week.estimatedGroceryCostInr).toBe(0);
    expect(week.warnings).toContain(VARIETY_WARNING);
  });
});

describe('buildWeek: cost and warnings', () => {
  it('adds up the grocery cost for the whole household', () => {
    const one = buildWeek(context(), createRng(1));
    const dayCost = one.days.reduce((s, d) => s + d.totals.costInr, 0);
    expect(one.estimatedGroceryCostInr).toBe(Math.round(dayCost));
    const two = buildWeek(context({ profile: profile({ householdSize: 2, weeklyBudgetInr: 7000 }) }), createRng(1));
    expect(two.estimatedGroceryCostInr).toBe(Math.round(two.days.reduce((s, d) => s + d.totals.costInr, 0) * 2));
  });
  it('warns when the week is over budget, with the budget relaxed notice', () => {
    const week = buildWeek(context({ profile: profile({ weeklyBudgetInr: 400 }) }), createRng(1));
    expect(week.warnings).toContain(BUDGET_WARNING);
    expect(week.warnings.some((w) => w.includes('over your budget of Rs 400'))).toBe(true);
  });
  it('counts days that miss their targets', () => {
    const base = fixture();
    base.recipes = base.recipes.map((r) => ({ ...r, nutrition: { ...r.nutrition, protein: 2 } }));
    const week = buildWeek(context({}, base), createRng(1));
    expect(week.warnings.some((w) => /\d+ days? do(es)? not fully meet your targets/.test(w))).toBe(true);
  });
  it('says "1 day does" for a single failing day', () => {
    const base = fixture();
    base.recipes = base.recipes.map((r) => (r.id === 'l1' ? { ...r, nutrition: { ...r.nutrition, kcal: 3000 } } : r));
    const week = buildWeek(context({ pins: [{ recipeId: 'l1', weekday: 3, slot: 'lunch' }] }, base), createRng(1));
    expect(week.warnings).toContain('1 day does not fully meet your targets');
  });
});

describe('buildWeek: days that miss the targets', () => {
  /** Breakfast 1 to 4 have enough protein. The others do not, so four of them must come twice. */
  const uneven = () => {
    const base = fixture();
    const poor = (r: PlannerRecipe) => r.mealTypes[0] === 'breakfast' && Number(r.id.slice(1)) > 4;
    // Pieces cannot be split, so bigger portions of the other meals do not help.
    return { ...base, recipes: base.recipes.map((r) => ({ ...r, serving: { unit: 'piece', quantity: 1 }, nutrition: { ...r.nutrition, protein: poor(r) ? 5 : r.nutrition.protein } })) };
  };

  it('uses a good recipe a second time before it lets a day miss the targets', () => {
    for (const seed of SEEDS) {
      const week = buildWeek(context({}, uneven()), createRng(seed));
      expect(week.days.every((d) => d.checkPassed)).toBe(true);
      expect(Math.max(...Object.values(counts(recipeIds(week))))).toBe(2);
      expect(week.warnings).toContain(VARIETY_WARNING);
    }
  });
  it('drops a "new to you" pick that makes the day miss the targets, but never a pin', () => {
    const base = fixture();
    const poor = Array.from({ length: 4 }, (_, i) => recipe(`poor${i}`, 'breakfast', 480, 1));
    const recipes = [...base.recipes, ...poor];
    const eatenRecipeIds = base.recipes.map((r) => r.id);
    for (const seed of SEEDS) {
      const week = buildWeek(context({ recipes, eatenRecipeIds }), createRng(seed));
      expect(week.days.every((d) => d.checkPassed)).toBe(true);
    }
    const pinned = buildWeek(context({ recipes, eatenRecipeIds, pins: [{ recipeId: 'poor0', weekday: 0, slot: 'breakfast' }] }), createRng(1));
    expect(mealOn(pinned, 0, 'breakfast')!.recipeId).toBe('poor0');
  });
  it('counts the "a bit short" days apart from the days that miss the targets', () => {
    const base = fixture();
    const low = { ...base, recipes: base.recipes.map((r) => ({ ...r, serving: { unit: 'piece', quantity: 1 }, nutrition: { ...r.nutrition, protein: r.nutrition.protein * 0.92 } })) };
    const week = buildWeek(context({ mainGoal: 'lose', weightKg: 70 }, low), createRng(1));
    expect(week.warnings).toContain('Protein is a bit short on 7 days');
    expect(week.warnings.some((w) => w.includes('not fully meet your targets'))).toBe(false);
    expect(week.warnings.filter(isNumberWarning)).toContain('Protein is a bit short on 7 days');
  });
});
