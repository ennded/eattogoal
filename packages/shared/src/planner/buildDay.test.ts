import { describe, expect, it } from 'vitest';
import type { MealType } from '../schemas/enums.js';
import {
  BUDGET_WARNING,
  MAX_RETRIES,
  MAX_SIDES,
  PROTEIN_SHORT_WARNING,
  SLOTS,
  buildDay,
  type BuiltDay,
  type DayContext,
} from './buildDay.js';
import { createRng } from './rng.js';
import type { FoodLookup, PlannerProfile, PlannerRecipe, ProteinSide } from './types.js';

const NOW = new Date('2026-06-15T09:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000).toISOString();

/** Daily targets: 2000 kcal, 100 g protein. The slots get 500 / 700 / 200 / 600 kcal. */
const TARGETS = { calories: 2000, protein: 100, fat: 56, carbs: 250 };

/** A recipe with fat at about 25% of its kcal, so a whole day passes the checkPlan fat rule. */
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

/** One recipe per slot: 480 + 680 + 190 + 580 = 1930 kcal and 100 g protein. */
function basicRecipes(): PlannerRecipe[] {
  return [recipe('b1', 'breakfast', 480, 25), recipe('l1', 'lunch', 680, 35), recipe('s1', 'snack', 190, 10), recipe('d1', 'dinner', 580, 30)];
}

function foodsFor(recipes: PlannerRecipe[]): FoodLookup {
  return Object.fromEntries(recipes.flatMap((r) => r.ingredients.map((i) => [i.foodId, { name: `Food ${i.foodId}`, proteinPer100g: 10 }])));
}

function profile(overrides: Partial<PlannerProfile> = {}): PlannerProfile {
  return {
    dietType: 'veg',
    allergens: [],
    avoidFoodIds: [],
    neverRecipeIds: [],
    dislikes: [],
    weeklyBudgetInr: 3500, // Rs 500 a day, one person
    householdSize: 1,
    ...overrides,
  };
}

function context(recipes: PlannerRecipe[], overrides: Partial<DayContext> = {}): DayContext {
  return {
    recipes,
    profile: profile(),
    targets: TARGETS,
    calorieFloor: 1200,
    mainGoal: 'eat_healthy',
    addOns: [],
    foods: foodsFor(recipes),
    now: NOW,
    ...overrides,
  };
}

const side = (id: string, kcal: number, protein: number, overrides: Partial<ProteinSide> = {}): ProteinSide => ({
  id,
  name: `Side ${id}`,
  dietType: 'veg',
  jainSafe: true,
  allergens: [],
  foodIds: [`f-${id}`],
  nutrition: { kcal, protein, carbs: 5, fat: 2 },
  costPerServing: 10,
  homeMeasure: '1 katori',
  rawGrams: 150,
  ...overrides,
});

const ids = (day: BuiltDay) => day.meals.map((m) => m.recipeId);
const bySlot = (day: BuiltDay, slot: MealType) => day.meals.filter((m) => m.slot === slot && m.kind === 'recipe');

describe('buildDay: a normal day', () => {
  const day = buildDay(context(basicRecipes()), createRng(1));

  it('picks one recipe for each slot, in order', () => {
    expect(day.meals.map((m) => m.slot)).toEqual(['breakfast', 'lunch', 'snack', 'dinner']);
    expect(ids(day)).toEqual(['b1', 'l1', 's1', 'd1']);
  });
  it('passes checkPlan on the first try', () => {
    expect(day.checkPassed).toBe(true);
    expect(day.failedRules).toEqual([]);
    expect(day.attempts).toBe(1);
    expect(day.warnings).toEqual([]);
  });
  it('adds the numbers up from the meals', () => {
    expect(day.totals.kcal).toBe(day.meals.reduce((s, m) => s + m.kcal, 0));
    expect(day.totals.protein).toBeCloseTo(day.meals.reduce((s, m) => s + m.protein, 0), 1);
    expect(day.totals.costInr).toBe(80);
  });
  it('keeps every portion between 0.75 and 1.5', () => {
    for (const meal of day.meals) {
      expect(meal.portion).toBeGreaterThanOrEqual(0.75);
      expect(meal.portion).toBeLessThanOrEqual(1.5);
    }
  });
  it('shows a home measure for every meal', () => {
    expect(day.meals.map((m) => m.homeMeasure)).toEqual(['1 katori', '1 katori', '1 katori', '1 katori']);
  });
  it('explains each choice', () => {
    expect(day.reasons).toHaveLength(4);
    expect(day.reasons[0]).toContain('breakfast: Dish b1');
  });
  it('says protein is met', () => {
    expect(day.proteinMet).toBe(true);
    expect(day.totals.protein).toBeGreaterThanOrEqual(95);
  });
});

describe('buildDay: seeded randomness', () => {
  const recipes = [
    ...basicRecipes(),
    recipe('b2', 'breakfast', 500, 25),
    recipe('b3', 'breakfast', 470, 26),
    recipe('l2', 'lunch', 700, 35),
    recipe('l3', 'lunch', 660, 36),
    recipe('d2', 'dinner', 600, 30),
    recipe('d3', 'dinner', 570, 31),
  ];
  it('gives the same day for the same seed', () => {
    const a = buildDay(context(recipes), createRng(99));
    const b = buildDay(context(recipes), createRng(99));
    expect(a).toEqual(b);
  });
  it('gives different days for different seeds', () => {
    const days = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) days.add(ids(buildDay(context(recipes), createRng(seed))).join(','));
    expect(days.size).toBeGreaterThan(3);
  });
  it('only picks from the top 5 scored recipes of a slot', () => {
    const many = [
      ...Array.from({ length: 8 }, (_, i) => recipe(`bx${i}`, 'breakfast', 480, 40 - i * 3)),
      recipe('l1', 'lunch', 680, 35),
      recipe('s1', 'snack', 190, 10),
      recipe('d1', 'dinner', 580, 30),
    ];
    const chosen = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) chosen.add(bySlot(buildDay(context(many), createRng(seed)), 'breakfast')[0]!.recipeId);
    for (const id of chosen) expect(['bx0', 'bx1', 'bx2', 'bx3', 'bx4']).toContain(id);
    expect(chosen.size).toBeGreaterThan(1);
  });
});

describe('buildDay: rules that must hold', () => {
  const pool = [
    ...basicRecipes(),
    recipe('l-bad', 'lunch', 680, 35, { dietType: 'nonveg' }),
    recipe('l-allergy', 'lunch', 680, 35, { allergens: ['peanut'] }),
    recipe('l-avoid', 'lunch', 680, 35, { ingredients: [{ foodId: 'f-avoided', rawGrams: 50 }] }),
    recipe('l-never', 'lunch', 680, 35),
    recipe('l-disliked', 'lunch', 680, 35),
  ];
  const strict = profile({
    dietType: 'veg',
    allergens: ['peanut'],
    avoidFoodIds: ['f-avoided'],
    neverRecipeIds: ['l-never'],
    dislikes: [{ recipeId: 'l-disliked', dislikedAt: daysAgo(10) }],
  });

  it('never uses a recipe that breaks diet, allergy, "I avoid", "never" or a recent dislike', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const day = buildDay(context(pool, { profile: strict }), createRng(seed));
      expect(bySlot(day, 'lunch').map((m) => m.recipeId)).toEqual(['l1']);
    }
  });
  it('allows a dislike that is older than 42 days', () => {
    const old = profile({ dislikes: [{ recipeId: 'l1', dislikedAt: daysAgo(50) }] });
    expect(ids(buildDay(context(basicRecipes(), { profile: old }), createRng(1)))).toContain('l1');
  });
  it('does not use a recipe in excludeRecipeIds (yesterday\'s meals)', () => {
    const two = [...basicRecipes(), recipe('l2', 'lunch', 690, 35)];
    for (let seed = 1; seed <= 20; seed++) {
      const day = buildDay(context(two, { excludeRecipeIds: ['l1'] }), createRng(seed));
      expect(ids(day)).not.toContain('l1');
      expect(ids(day)).toContain('l2');
    }
  });
  it('never uses the same recipe twice in one day', () => {
    const both = [recipe('x1', 'lunch', 650, 35, { mealTypes: ['lunch', 'dinner'] }), recipe('x2', 'dinner', 580, 30, { mealTypes: ['lunch', 'dinner'] }), recipe('b1', 'breakfast', 480, 25), recipe('s1', 'snack', 190, 10)];
    for (let seed = 1; seed <= 30; seed++) {
      const found = ids(buildDay(context(both), createRng(seed)));
      expect(new Set(found).size).toBe(found.length);
    }
  });
  it('treats Jain as veg for checkPlan and keeps Jain-safe recipes only', () => {
    const jainPool = [...basicRecipes(), recipe('l-root', 'lunch', 680, 35, { jainSafe: false })];
    const day = buildDay(context(jainPool, { profile: profile({ dietType: 'jain' }) }), createRng(4));
    expect(bySlot(day, 'lunch').map((m) => m.recipeId)).toEqual(['l1']);
    expect(day.checkPassed).toBe(true);
  });
});

describe('buildDay: protein is short', () => {
  it('swaps the lowest-protein meal for a higher-protein one', () => {
    const recipes = [
      recipe('b-low', 'breakfast', 480, 5),
      recipe('b-high', 'breakfast', 480, 45),
      recipe('l1', 'lunch', 680, 25),
      recipe('s1', 'snack', 190, 10),
      recipe('d1', 'dinner', 580, 25),
    ];
    let swaps = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const day = buildDay(context(recipes), createRng(seed));
      expect(day.proteinMet).toBe(true);
      expect(bySlot(day, 'breakfast')[0]!.recipeId).toBe('b-high');
      if (day.reasons.some((r) => r.startsWith('protein: swapped'))) swaps += 1;
    }
    expect(swaps).toBeGreaterThan(0);
  });

  it('does not swap when the better recipe would push calories more than 10% over', () => {
    const recipes = [
      recipe('b-low', 'breakfast', 480, 5),
      recipe('b-heavy', 'breakfast', 1100, 60), // portion 0.75 = 825 kcal, so the day is over 2200
      recipe('l1', 'lunch', 680, 25),
      recipe('s1', 'snack', 190, 10),
      recipe('d1', 'dinner', 580, 25),
    ];
    for (let seed = 1; seed <= 40; seed++) {
      const day = buildDay(context(recipes), createRng(seed));
      // b-heavy can still be a first random pick, but the protein swap must never move to it.
      expect(day.reasons.some((r) => r.startsWith('protein: swapped') && r.includes('b-heavy'))).toBe(false);
    }
  });

  const short = [recipe('b1', 'breakfast', 480, 20), recipe('l1', 'lunch', 680, 25), recipe('s1', 'snack', 190, 5), recipe('d1', 'dinner', 580, 25)];
  const sides = [side('curd', 90, 11), side('chana', 120, 10), side('milk', 120, 8), side('egg', 140, 13, { dietType: 'egg', allergens: ['egg'] })];

  it('adds the best protein sides that fit the diet, up to 2', () => {
    const day = buildDay(context(short, { sides }), createRng(1));
    const added = day.meals.filter((m) => m.kind === 'side').map((m) => m.recipeId);
    expect(added).toEqual(['curd', 'chana']); // veg: no egg
    expect(added.length).toBeLessThanOrEqual(MAX_SIDES);
    expect(day.proteinMet).toBe(true);
    expect(day.checkPassed).toBe(true);
  });
  it('puts the side right after the snack', () => {
    const day = buildDay(context(short, { sides }), createRng(1));
    expect(day.meals.map((m) => m.recipeId)).toEqual(['b1', 'l1', 's1', 'curd', 'chana', 'd1']);
  });
  it('uses an egg side for an egg-eater (it has the most protein)', () => {
    const day = buildDay(context(short, { sides, profile: profile({ dietType: 'egg' }) }), createRng(1));
    expect(day.meals.filter((m) => m.kind === 'side').map((m) => m.recipeId)).toEqual(['egg', 'curd']);
  });
  it('skips sides that break the diet (vegan), allergy, "I avoid" or Jain rules', () => {
    const veganShort = short.map((r) => ({ ...r, dietType: 'vegan' as const }));
    const vegan = buildDay(context(veganShort, { sides: [side('curd', 90, 11), side('soya', 100, 10, { dietType: 'vegan' })], profile: profile({ dietType: 'vegan' }) }), createRng(1));
    expect(vegan.meals.filter((m) => m.kind === 'side').map((m) => m.recipeId)).toEqual(['soya']);

    const allergy = buildDay(context(short, { sides: [side('curd', 90, 11, { allergens: ['milk'] }), side('chana', 120, 10)], profile: profile({ allergens: ['milk'] }) }), createRng(1));
    expect(allergy.meals.filter((m) => m.kind === 'side').map((m) => m.recipeId)).toEqual(['chana']);

    const avoid = buildDay(context(short, { sides: [side('curd', 90, 11), side('chana', 120, 10)], profile: profile({ avoidFoodIds: ['f-curd'] }) }), createRng(1));
    expect(avoid.meals.filter((m) => m.kind === 'side').map((m) => m.recipeId)).toEqual(['chana']);

    const jain = buildDay(context(short, { sides: [side('curd', 90, 11, { jainSafe: false }), side('chana', 120, 10)], profile: profile({ dietType: 'jain' }) }), createRng(1));
    expect(jain.meals.filter((m) => m.kind === 'side').map((m) => m.recipeId)).toEqual(['chana']);
  });
  it('does not add a side that would push calories more than 10% over', () => {
    const day = buildDay(context(short, { sides: [side('big', 600, 30)] }), createRng(1));
    expect(day.meals.some((m) => m.kind === 'side')).toBe(false);
    expect(day.proteinMet).toBe(false);
  });
  it('does not add sides when protein is already enough', () => {
    const day = buildDay(context(basicRecipes(), { sides }), createRng(1));
    expect(day.meals.some((m) => m.kind === 'side')).toBe(false);
  });
  it('stays honest when sides cannot close the gap', () => {
    const day = buildDay(context(short, { sides: [side('tiny', 20, 1)] }), createRng(1));
    expect(day.proteinMet).toBe(false);
    expect(day.checkPassed).toBe(false);
    expect(day.failedRules).toContain('protein');
    expect(day.warnings.some((w) => w.includes('does not fully meet'))).toBe(true);
  });
});

describe('buildDay: checkPlan retries', () => {
  it('builds again when the day fails checkPlan, and ends with a passing day', () => {
    const recipes = [...basicRecipes(), recipe('l-huge', 'lunch', 1700, 40)]; // pushes the day over 2200 kcal
    let retried = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const day = buildDay(context(recipes), createRng(seed));
      expect(day.checkPassed).toBe(true);
      expect(bySlot(day, 'lunch')[0]!.recipeId).toBe('l1');
      if (day.attempts > 1) retried += 1;
    }
    expect(retried).toBeGreaterThan(0);
  });
  it('stops after 5 retries and returns the best day with a warning', () => {
    const recipes = [recipe('b1', 'breakfast', 480, 25), recipe('l-huge', 'lunch', 1700, 40), recipe('s1', 'snack', 190, 10), recipe('d1', 'dinner', 580, 30)];
    const day = buildDay(context(recipes), createRng(5));
    expect(day.attempts).toBe(MAX_RETRIES + 1);
    expect(day.checkPassed).toBe(false);
    expect(day.failedRules).toContain('calories');
    expect(day.warnings.some((w) => w.includes('does not fully meet the plan rules'))).toBe(true);
    expect(day.meals).toHaveLength(4);
  });
});

describe('buildDay: nothing fits the budget', () => {
  const pricey = [recipe('b1', 'breakfast', 480, 25), recipe('l-pricey', 'lunch', 680, 35, { costPerServing: 400 }), recipe('s1', 'snack', 190, 10), recipe('d1', 'dinner', 580, 30)];

  it('relaxes ONLY the budget rule and warns', () => {
    const day = buildDay(context(pricey), createRng(1));
    expect(bySlot(day, 'lunch').map((m) => m.recipeId)).toEqual(['l-pricey']);
    expect(day.warnings).toContain(BUDGET_WARNING);
    expect(day.reasons.some((r) => r.includes('budget rule was relaxed'))).toBe(true);
  });
  it('does not fail checkPlan for the budget the user was already warned about', () => {
    const day = buildDay(context(pricey), createRng(1));
    expect(day.checkPassed).toBe(true);
    expect(day.failedRules).not.toContain('budget');
  });
  it('does not warn when everything fits', () => {
    expect(buildDay(context(basicRecipes()), createRng(1)).warnings).not.toContain(BUDGET_WARNING);
  });
  it('never relaxes diet, allergens, "I avoid" or "never" along with the budget', () => {
    const blocked = [
      recipe('b1', 'breakfast', 480, 25),
      recipe('l-nonveg', 'lunch', 680, 35, { costPerServing: 400, dietType: 'nonveg' }),
      recipe('l-allergy', 'lunch', 680, 35, { costPerServing: 400, allergens: ['peanut'] }),
      recipe('l-avoid', 'lunch', 680, 35, { costPerServing: 400, ingredients: [{ foodId: 'f-avoided', rawGrams: 50 }] }),
      recipe('l-never', 'lunch', 680, 35, { costPerServing: 400 }),
      recipe('s1', 'snack', 190, 10),
      recipe('d1', 'dinner', 580, 30),
    ];
    const strict = profile({ allergens: ['peanut'], avoidFoodIds: ['f-avoided'], neverRecipeIds: ['l-never'] });
    const day = buildDay(context(blocked, { profile: strict }), createRng(1));
    expect(bySlot(day, 'lunch')).toEqual([]);
    expect(day.warnings.some((w) => w.includes('could not find a lunch recipe'))).toBe(true);
    expect(day.warnings).not.toContain(BUDGET_WARNING);
  });
});

describe('buildDay: a slot with no recipe', () => {
  it('returns the other meals and a clear warning, and does not throw', () => {
    const recipes = basicRecipes().filter((r) => r.id !== 'd1');
    const day = buildDay(context(recipes), createRng(1));
    expect(day.meals.map((m) => m.slot)).toEqual(['breakfast', 'lunch', 'snack']);
    expect(day.warnings.some((w) => w.includes('could not find a dinner recipe that fits your diet, allergies and dislikes'))).toBe(true);
    expect(day.attempts).toBe(1); // trying again cannot help
    expect(day.checkPassed).toBe(false);
  });
  it('handles a day with no recipes at all', () => {
    const day = buildDay(context([]), createRng(1));
    expect(day.meals).toEqual([]);
    expect(day.totals).toEqual({ kcal: 0, protein: 0, carbs: 0, fat: 0, costInr: 0 });
    expect(day.failedRules).toEqual(['no_meals']);
    expect(day.checkPassed).toBe(false);
    expect(day.proteinMet).toBe(false);
    expect(day.warnings).toHaveLength(SLOTS.length);
  });
  it('does not try sides when there are no meals', () => {
    const day = buildDay(context([], { sides: [side('curd', 90, 11)] }), createRng(1));
    expect(day.meals).toEqual([]);
  });
});

describe('buildDay: scoring still drives the choice', () => {
  it('prefers a recipe the user liked, more often', () => {
    const recipes = [...basicRecipes(), recipe('l2', 'lunch', 680, 35)];
    let liked = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const day = buildDay(context(recipes, { likedRecipeIds: ['l2'] }), createRng(seed));
      if (bySlot(day, 'lunch')[0]!.recipeId === 'l2') liked += 1;
    }
    expect(liked).toBeGreaterThan(55);
  });
  it('avoids the same main protein source twice in a day when it can', () => {
    const foods: FoodLookup = {
      'f-b1': { name: 'Paneer', proteinPer100g: 18 },
      'f-l1': { name: 'Paneer', proteinPer100g: 18 },
      'f-l2': { name: 'Toor dal', proteinPer100g: 22 },
      'f-s1': { name: 'Rice', proteinPer100g: 2 },
      'f-d1': { name: 'Rice', proteinPer100g: 2 },
    };
    const recipes = [...basicRecipes(), recipe('l2', 'lunch', 680, 35)];
    let dal = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const day = buildDay(context(recipes, { foods }), createRng(seed));
      if (bySlot(day, 'lunch')[0]!.recipeId === 'l2') dal += 1;
    }
    expect(dal).toBeGreaterThan(35);
  });
});

describe('buildDay: fixed slots (pins and new-to-you picks)', () => {
  const pool = [...basicRecipes(), recipe('l2', 'lunch', 690, 35), recipe('d2', 'dinner', 590, 30)];

  it('uses the fixed recipe for its slot and says so', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const day = buildDay(context(pool, { forced: { lunch: pool.find((r) => r.id === 'l2')! } }), createRng(seed));
      expect(bySlot(day, 'lunch').map((m) => m.recipeId)).toEqual(['l2']);
      expect(day.reasons.some((r) => r.includes('Dish l2 (fixed for this slot)'))).toBe(true);
    }
  });
  it('keeps a fixed recipe even when it is not in the recipe list or is excluded', () => {
    const outside = recipe('l-out', 'lunch', 680, 35);
    const day = buildDay(context(basicRecipes(), { forced: { lunch: outside }, excludeRecipeIds: ['l-out'] }), createRng(1));
    expect(bySlot(day, 'lunch').map((m) => m.recipeId)).toEqual(['l-out']);
    expect(day.checkPassed).toBe(true);
  });
  it('never swaps a fixed recipe in the protein fix', () => {
    const lowProteinFixed = recipe('b-fixed', 'breakfast', 480, 2);
    const recipes = [recipe('b-high', 'breakfast', 480, 45), recipe('l1', 'lunch', 680, 20), recipe('s1', 'snack', 190, 10), recipe('d1', 'dinner', 580, 20)];
    for (let seed = 1; seed <= 20; seed++) {
      const day = buildDay(context(recipes, { forced: { breakfast: lowProteinFixed } }), createRng(seed));
      expect(bySlot(day, 'breakfast').map((m) => m.recipeId)).toEqual(['b-fixed']);
    }
  });
  it('does not pick a fixed recipe again in another slot', () => {
    const both = [recipe('x1', 'lunch', 650, 35, { mealTypes: ['lunch', 'dinner'] }), recipe('x2', 'dinner', 580, 30, { mealTypes: ['lunch', 'dinner'] }), ...basicRecipes()];
    for (let seed = 1; seed <= 20; seed++) {
      const found = ids(buildDay(context(both, { forced: { lunch: both[0]! } }), createRng(seed)));
      expect(new Set(found).size).toBe(found.length);
    }
  });
  it('the fixed recipe\'s protein source counts for the other slots', () => {
    const foods: FoodLookup = { 'f-l1': { name: 'Paneer', proteinPer100g: 18 }, 'f-l2': { name: 'Toor dal', proteinPer100g: 22 }, 'f-d1': { name: 'Paneer', proteinPer100g: 18 }, 'f-d2': { name: 'Toor dal', proteinPer100g: 22 } };
    let dal = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const day = buildDay(context(pool, { foods, forced: { lunch: pool.find((r) => r.id === 'l1')! } }), createRng(seed));
      if (bySlot(day, 'dinner')[0]!.recipeId === 'd2') dal += 1;
    }
    expect(dal).toBeGreaterThan(35); // paneer lunch, so dinner leans to dal
  });
});

describe('buildDay: treat slots', () => {
  it('leaves the slot empty, notes its calories, and passes checkPlan with the lower targets', () => {
    const day = buildDay(context(basicRecipes(), { treatSlots: ['dinner'] }), createRng(1));
    expect(day.meals.map((m) => m.slot)).toEqual(['breakfast', 'lunch', 'snack']);
    expect(day.treats).toEqual([{ slot: 'dinner', kcal: 600 }]);
    expect(day.checkPassed).toBe(true);
    expect(day.warnings).toEqual([]);
    expect(day.attempts).toBe(1);
  });
  it('handles two treats and keeps slot order in the treat list', () => {
    const day = buildDay(context(basicRecipes(), { treatSlots: ['dinner', 'lunch'] }), createRng(1));
    expect(day.treats.map((t) => t.slot)).toEqual(['lunch', 'dinner']);
    expect(day.meals.map((m) => m.slot)).toEqual(['breakfast', 'snack']);
  });
  it('a day with no treats has an empty treat list', () => {
    expect(buildDay(context(basicRecipes()), createRng(1)).treats).toEqual([]);
  });
  it('still needs enough protein for the rest of the day', () => {
    const lowProtein = [recipe('b1', 'breakfast', 480, 5), recipe('l1', 'lunch', 680, 5), recipe('s1', 'snack', 190, 2), recipe('d1', 'dinner', 580, 5)];
    const day = buildDay(context(lowProtein, { treatSlots: ['dinner'] }), createRng(1));
    expect(day.proteinMet).toBe(false);
    expect(day.failedRules).toContain('protein');
  });
  it('a treat slot is not a missing recipe (no warning, no extra tries)', () => {
    const day = buildDay(context(basicRecipes().filter((r) => r.id !== 'd1'), { treatSlots: ['dinner'] }), createRng(1));
    expect(day.warnings.some((w) => w.includes('could not find'))).toBe(false);
  });
});

describe('buildDay: protein source rotation over the week', () => {
  it('leans away from a source used on earlier days this week', () => {
    const foods: FoodLookup = { 'f-l1': { name: 'Paneer', proteinPer100g: 18 }, 'f-l2': { name: 'Toor dal', proteinPer100g: 22 } };
    const recipes = [...basicRecipes(), recipe('l2', 'lunch', 680, 35)];
    let dal = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const day = buildDay(context(recipes, { foods, proteinSourcesThisWeek: ['paneer', 'paneer', 'paneer', 'paneer'] }), createRng(seed));
      if (bySlot(day, 'lunch')[0]!.recipeId === 'l2') dal += 1;
    }
    expect(dal).toBeGreaterThan(45);
  });
});

describe('buildDay: calories, protein and fat together', () => {
  const nutrition = (kcal: number, protein: number, fat: number) => ({ kcal, protein, carbs: 50, fat, fibre: 5 });

  it('picks a leaner dish when the first choices have too much fat', () => {
    const recipes = [
      ...basicRecipes().filter((r) => r.id !== 'l1'),
      // More protein, so these score best, but every day with them is above 30% fat.
      ...[1, 2, 3, 4, 5, 6].map((i) => recipe(`l-oily${i}`, 'lunch', 680, 45, { nutrition: nutrition(680, 45, 45) })),
      recipe('l-lean', 'lunch', 680, 35),
    ];
    for (let seed = 1; seed <= 20; seed++) {
      const day = buildDay(context(recipes), createRng(seed));
      expect(day.checkPassed).toBe(true);
      expect(bySlot(day, 'lunch')[0]!.recipeId).toBe('l-lean');
    }
  });

  it('fits the portions of all meals together when single meals are off', () => {
    const recipes = [recipe('b1', 'breakfast', 330, 17), recipe('l1', 'lunch', 480, 25), recipe('s1', 'snack', 150, 8), recipe('d1', 'dinner', 620, 31)];
    const day = buildDay(context(recipes), createRng(1));
    expect(day.checkPassed).toBe(true);
    for (const meal of day.meals) expect((meal.portion * 4) % 1).toBe(0); // quarters
  });
});

describe('buildDay: protein is a bit short', () => {
  // The most protein a day can have is `grams`, in 2000 kcal. The target is 100 g.
  const dayWith = (grams: number, overrides: Partial<DayContext> = {}) => {
    const recipes = ([['b1', 'breakfast', 500], ['l1', 'lunch', 700], ['s1', 'snack', 200], ['d1', 'dinner', 600]] as const).map(([id, slot, kcal]) =>
      recipe(id, slot, kcal, 0, { serving: { unit: 'piece', quantity: 1 }, nutrition: { kcal, protein: (grams * kcal) / 2000, carbs: 60, fat: Math.round(kcal / 36), fibre: 5 } }),
    );
    return buildDay(context(recipes, { mainGoal: 'lose', weightKg: 70, ...overrides }), createRng(1));
  };

  it('a vegetarian who wants to lose weight may get 90% of the target, with an honest note', () => {
    const day = dayWith(92);
    expect(day).toMatchObject({ proteinABitShort: true, checkPassed: false, proteinMet: false, failedRules: ['protein'], warnings: [PROTEIN_SHORT_WARNING] });
  });
  it('below 90% it is a normal failure, not "a bit short"', () => {
    const day = dayWith(88);
    expect(day.proteinABitShort).toBe(false);
    expect(day.warnings).not.toContain(PROTEIN_SHORT_WARNING);
    expect(day.warnings.some((w) => w.includes('does not fully meet'))).toBe(true);
  });
  it('never below 0.83 g per kg', () => {
    expect(dayWith(92, { weightKg: 110 }).proteinABitShort).toBe(true); // 91.3 g
    expect(dayWith(92, { weightKg: 112 }).proteinABitShort).toBe(false); // 93 g
    expect(dayWith(92, { weightKg: undefined }).proteinABitShort).toBe(false);
  });
  it('not for other goals, and not for egg and non-veg eaters', () => {
    for (const mainGoal of ['gain', 'build_muscle', 'eat_healthy'] as const) expect(dayWith(92, { mainGoal }).proteinABitShort).toBe(false);
    for (const dietType of ['egg', 'nonveg'] as const) expect(dayWith(92, { profile: profile({ dietType }) }).proteinABitShort).toBe(false);
  });
  it('not when a better day exists', () => {
    const recipes = [...basicRecipes(), ...[1, 2, 3, 4, 5, 6].map((i) => recipe(`l-low${i}`, 'lunch', 680, 27, { tags: ['low'] }))];
    for (let seed = 1; seed <= 20; seed++) {
      const day = buildDay(context(recipes, { mainGoal: 'lose', weightKg: 70, likedRecipeIds: recipes.filter((r) => r.tags.length > 0).map((r) => r.id) }), createRng(seed));
      expect(day.checkPassed).toBe(true);
    }
  });
});

describe('buildDay: the search keeps the hard rules', () => {
  it('never reaches the targets with a dish that breaks diet, allergy, "I avoid", "never" or a dislike', () => {
    const rich = (id: string, overrides: Partial<PlannerRecipe>) => recipe(id, 'lunch', 680, 60, overrides);
    const low = basicRecipes().map((r) => ({ ...r, nutrition: { ...r.nutrition, protein: r.nutrition.protein * 0.6 } }));
    const recipes = [...low, rich('x-meat', { dietType: 'nonveg' }), rich('x-nut', { allergens: ['peanut'] }), rich('x-avoid', {}), rich('x-never', {}), rich('x-dislike', {}), rich('x-draft', { status: 'draft' })];
    const strict = profile({ allergens: ['peanut'], avoidFoodIds: ['f-x-avoid'], neverRecipeIds: ['x-never'], dislikes: [{ recipeId: 'x-dislike', dislikedAt: daysAgo(3) }] });
    const day = buildDay(context(recipes, { profile: strict }), createRng(1));
    expect(ids(day).filter((id) => id.startsWith('x-'))).toEqual([]);
    expect(day.checkPassed).toBe(false);
  });
  it('never goes below the calorie floor', () => {
    const small = [recipe('b1', 'breakfast', 300, 20), recipe('l1', 'lunch', 420, 25), recipe('s1', 'snack', 120, 8), recipe('d1', 'dinner', 360, 22)];
    const day = buildDay(context(small, { targets: { calories: 1200, protein: 73, fat: 33, carbs: 152 }, calorieFloor: 1200 }), createRng(1));
    expect(day.checkPassed).toBe(true);
    expect(day.totals.kcal).toBeGreaterThanOrEqual(1200);
  });
});
