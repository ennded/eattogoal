import { describe, expect, it } from 'vitest';
import { mealSplit } from '../nutrition/mealSplit.js';
import { dietFits, filterRecipes, isDislikeActive, perMealBudget, rejectReason, slotCalorieShare, type FilterOptions } from './filter.js';
import type { PlannerProfile, PlannerRecipe } from './types.js';

const NOW = new Date('2026-06-15T09:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000);

function recipe(overrides: Partial<PlannerRecipe> = {}): PlannerRecipe {
  return {
    id: 'r1',
    name: 'Poha',
    ingredients: [{ foodId: 'f-poha', rawGrams: 60 }],
    mealTypes: ['breakfast'],
    regions: ['maharashtrian'],
    styles: ['home'],
    tags: [],
    status: 'approved',
    dietType: 'vegan',
    jainSafe: true,
    allergens: [],
    costPerServing: 20,
    nutrition: { kcal: 300, protein: 8, carbs: 50, fat: 8, fibre: 4 },
    ...overrides,
  };
}

function profile(overrides: Partial<PlannerProfile> = {}): PlannerProfile {
  return {
    dietType: 'nonveg',
    allergens: [],
    avoidFoodIds: [],
    neverRecipeIds: [],
    dislikes: [],
    weeklyBudgetInr: 3500, // Rs 500 a day for 1 person
    householdSize: 1,
    ...overrides,
  };
}

// Breakfast is 25% of the day here, so its budget is 3500 / 7 x 0.25 x 1.2 = Rs 150.
const options: FilterOptions = { now: NOW, slotCalorieShare: 0.25 };
const pass = (r: PlannerRecipe, p: PlannerProfile = profile(), slot: 'breakfast' | 'lunch' | 'snack' | 'dinner' = 'breakfast') =>
  filterRecipes([r], p, slot, options).length === 1;

describe('filterRecipes: status', () => {
  it('keeps approved recipes', () => {
    expect(pass(recipe())).toBe(true);
  });
  it.each(['draft', 'retired'] as const)('drops %s recipes', (status) => {
    expect(pass(recipe({ status }))).toBe(false);
    expect(rejectReason(recipe({ status }), profile(), 'breakfast', options)).toBe('not_approved');
  });
});

describe('filterRecipes: meal slot', () => {
  it('keeps a recipe made for the slot', () => {
    expect(pass(recipe({ mealTypes: ['lunch', 'dinner'] }), profile(), 'dinner')).toBe(true);
  });
  it('drops a recipe that is not made for the slot', () => {
    expect(pass(recipe({ mealTypes: ['lunch'] }), profile(), 'breakfast')).toBe(false);
    expect(rejectReason(recipe({ mealTypes: ['lunch'] }), profile(), 'breakfast', options)).toBe('wrong_slot');
  });
});

describe('filterRecipes: diet type', () => {
  const veg = recipe({ id: 'veg', dietType: 'veg' });
  const egg = recipe({ id: 'egg', dietType: 'egg' });
  const nonveg = recipe({ id: 'nonveg', dietType: 'nonveg' });
  const vegan = recipe({ id: 'vegan', dietType: 'vegan' });
  const ids = (p: PlannerProfile) => filterRecipes([vegan, veg, egg, nonveg], p, 'breakfast', options).map((r) => r.id);

  it('veg user: veg (and vegan) only', () => {
    expect(ids(profile({ dietType: 'veg' }))).toEqual(['vegan', 'veg']);
  });
  it('veg + egg user: veg or egg', () => {
    expect(ids(profile({ dietType: 'egg' }))).toEqual(['vegan', 'veg', 'egg']);
  });
  it('non-veg user: everything', () => {
    expect(ids(profile({ dietType: 'nonveg' }))).toEqual(['vegan', 'veg', 'egg', 'nonveg']);
  });
  it('vegan user: vegan only', () => {
    expect(ids(profile({ dietType: 'vegan' }))).toEqual(['vegan']);
  });
  it('Jain user: only jainSafe recipes', () => {
    const jainVeg = recipe({ id: 'jain', dietType: 'veg', jainSafe: true });
    const onionVeg = recipe({ id: 'onion', dietType: 'veg', jainSafe: false });
    expect(filterRecipes([jainVeg, onionVeg], profile({ dietType: 'jain' }), 'breakfast', options).map((r) => r.id)).toEqual(['jain']);
  });
  it('Jain user: never egg or meat, even if flagged jainSafe by mistake', () => {
    const wrong = recipe({ id: 'wrong', dietType: 'egg', jainSafe: true });
    expect(pass(wrong, profile({ dietType: 'jain' }))).toBe(false);
    expect(rejectReason(wrong, profile({ dietType: 'jain' }), 'breakfast', options)).toBe('diet');
  });
});

describe('filterRecipes: allergens', () => {
  it('drops a recipe with an allergen from the profile', () => {
    expect(pass(recipe({ allergens: ['milk', 'peanut'] }), profile({ allergens: ['peanut'] }))).toBe(false);
    expect(rejectReason(recipe({ allergens: ['peanut'] }), profile({ allergens: ['peanut'] }), 'breakfast', options)).toBe('allergen');
  });
  it('keeps a recipe whose allergens are not on the profile', () => {
    expect(pass(recipe({ allergens: ['milk'] }), profile({ allergens: ['peanut'] }))).toBe(true);
  });
});

describe('filterRecipes: "I avoid" ingredients', () => {
  const r = recipe({ ingredients: [{ foodId: 'f-rice', rawGrams: 50 }, { foodId: 'f-karela', rawGrams: 80 }] });
  it('drops a recipe with an ingredient on the avoid list', () => {
    expect(pass(r, profile({ avoidFoodIds: ['f-karela'] }))).toBe(false);
    expect(rejectReason(r, profile({ avoidFoodIds: ['f-karela'] }), 'breakfast', options)).toBe('avoided_ingredient');
  });
  it('keeps it when the avoided food is not in the recipe', () => {
    expect(pass(r, profile({ avoidFoodIds: ['f-brinjal'] }))).toBe(true);
  });
});

describe('filterRecipes: "never show again"', () => {
  it('drops a recipe on the never list, keeps others', () => {
    const a = recipe({ id: 'a' });
    const b = recipe({ id: 'b' });
    expect(filterRecipes([a, b], profile({ neverRecipeIds: ['a'] }), 'breakfast', options).map((r) => r.id)).toEqual(['b']);
    expect(rejectReason(a, profile({ neverRecipeIds: ['a'] }), 'breakfast', options)).toBe('never');
  });
});

describe('filterRecipes: disliked recipes (42 days)', () => {
  const r = recipe({ id: 'dis' });
  it('drops a recipe disliked less than 42 days ago', () => {
    expect(pass(r, profile({ dislikes: [{ recipeId: 'dis', dislikedAt: daysAgo(1) }] }))).toBe(false);
    expect(pass(r, profile({ dislikes: [{ recipeId: 'dis', dislikedAt: daysAgo(41) }] }))).toBe(false);
    expect(rejectReason(r, profile({ dislikes: [{ recipeId: 'dis', dislikedAt: daysAgo(10) }] }), 'breakfast', options)).toBe('recent_dislike');
  });
  it('lets it come back at 42 days or more', () => {
    expect(pass(r, profile({ dislikes: [{ recipeId: 'dis', dislikedAt: daysAgo(42) }] }))).toBe(true);
    expect(pass(r, profile({ dislikes: [{ recipeId: 'dis', dislikedAt: daysAgo(90) }] }))).toBe(true);
  });
  it('accepts the date as an ISO string', () => {
    expect(pass(r, profile({ dislikes: [{ recipeId: 'dis', dislikedAt: daysAgo(3).toISOString() }] }))).toBe(false);
  });
  it('uses the newest dislike when there are several', () => {
    const p = profile({
      dislikes: [
        { recipeId: 'dis', dislikedAt: daysAgo(100) },
        { recipeId: 'dis', dislikedAt: daysAgo(5) },
      ],
    });
    expect(pass(r, p)).toBe(false);
  });
  it('ignores dislikes of other recipes', () => {
    expect(pass(r, profile({ dislikes: [{ recipeId: 'other', dislikedAt: daysAgo(1) }] }))).toBe(true);
  });
});

describe('filterRecipes: budget', () => {
  it('computes the per-meal budget: weekly / (7 x people) x slot share x 1.2', () => {
    expect(perMealBudget(profile(), 0.25)).toBeCloseTo(150, 6);
    expect(perMealBudget(profile({ householdSize: 2 }), 0.25)).toBeCloseTo(75, 6);
    expect(perMealBudget(profile({ weeklyBudgetInr: 7000 }), 0.4)).toBeCloseTo(480, 6);
  });
  it('keeps a recipe that costs exactly the budget (20% slack included)', () => {
    expect(pass(recipe({ costPerServing: 150 }))).toBe(true);
  });
  it('drops a recipe that costs more than the budget', () => {
    expect(pass(recipe({ costPerServing: 150.5 }))).toBe(false);
    expect(rejectReason(recipe({ costPerServing: 200 }), profile(), 'breakfast', options)).toBe('over_budget');
  });
  it('multiplies the cost by the portion', () => {
    const r = recipe({ costPerServing: 100 });
    expect(filterRecipes([r], profile(), 'breakfast', { ...options, portion: 1.5 })).toHaveLength(1); // 150
    expect(filterRecipes([r], profile(), 'breakfast', { ...options, portion: 1.6 })).toHaveLength(0); // 160
  });
  it('a bigger household means a smaller budget for each person', () => {
    const r = recipe({ costPerServing: 100 });
    expect(pass(r, profile({ householdSize: 1 }))).toBe(true);
    expect(pass(r, profile({ householdSize: 2 }))).toBe(false);
  });
  it('a bigger slot share allows a more expensive recipe', () => {
    const r = recipe({ costPerServing: 200 });
    expect(filterRecipes([r], profile(), 'breakfast', { now: NOW, slotCalorieShare: 0.25 })).toHaveLength(0);
    expect(filterRecipes([r], profile(), 'breakfast', { now: NOW, slotCalorieShare: 0.4 })).toHaveLength(1);
  });
  it('treats a household of 0 like 1 (no divide by zero)', () => {
    expect(perMealBudget(profile({ householdSize: 0 }), 0.25)).toBeCloseTo(150, 6);
  });
});

describe('filterRecipes: food style and region are NOT filters', () => {
  it('keeps recipes that do not match the profile style or region', () => {
    const r = recipe({ styles: ['modern'], regions: ['punjabi'] });
    expect(pass(r, profile({ foodStyle: 'home', region: 'maharashtrian' }))).toBe(true);
  });
});

describe('filterRecipes: all rules together', () => {
  it('keeps the order and returns only recipes that pass everything', () => {
    const good1 = recipe({ id: 'g1' });
    const bad = recipe({ id: 'bad', status: 'draft' });
    const good2 = recipe({ id: 'g2' });
    expect(filterRecipes([good1, bad, good2], profile(), 'breakfast', options).map((r) => r.id)).toEqual(['g1', 'g2']);
  });
  it('returns an empty list (not an error) when nothing passes', () => {
    expect(filterRecipes([recipe({ status: 'retired' })], profile(), 'breakfast', options)).toEqual([]);
    expect(filterRecipes([], profile(), 'breakfast', options)).toEqual([]);
  });
  it('does not change the input list', () => {
    const list = [recipe({ id: 'a' }), recipe({ id: 'b', status: 'draft' })];
    filterRecipes(list, profile(), 'breakfast', options);
    expect(list.map((r) => r.id)).toEqual(['a', 'b']);
  });
});

describe('slotCalorieShare', () => {
  it('turns mealSplit calories into shares that add up to 1', () => {
    const split = mealSplit({ calories: 2000, protein: 100, carbs: 250, fat: 60 });
    const shares = (['breakfast', 'lunch', 'snack', 'dinner'] as const).map((s) => slotCalorieShare(split, s));
    expect(shares.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    expect(shares[1]).toBeGreaterThan(shares[2]!); // lunch is bigger than the snack
  });
  it('returns 0 when the split has no calories', () => {
    const zero = { calories: 0, protein: 0 };
    expect(slotCalorieShare({ breakfast: zero, lunch: zero, snack: zero, dinner: zero }, 'lunch')).toBe(0);
  });
});

describe('filterRecipes: ignoreBudget (used only when nothing fits the budget)', () => {
  const pricey = recipe({ costPerServing: 400 });
  it('keeps an over-budget recipe when ignoreBudget is on', () => {
    expect(filterRecipes([pricey], profile(), 'breakfast', options)).toHaveLength(0);
    expect(filterRecipes([pricey], profile(), 'breakfast', { ...options, ignoreBudget: true })).toHaveLength(1);
  });
  it('still applies every other rule when ignoreBudget is on', () => {
    const on = { ...options, ignoreBudget: true };
    expect(filterRecipes([recipe({ costPerServing: 400, dietType: 'nonveg' })], profile({ dietType: 'veg' }), 'breakfast', on)).toHaveLength(0);
    expect(filterRecipes([recipe({ costPerServing: 400, allergens: ['peanut'] })], profile({ allergens: ['peanut'] }), 'breakfast', on)).toHaveLength(0);
    expect(filterRecipes([recipe({ costPerServing: 400, ingredients: [{ foodId: 'f-x', rawGrams: 10 }] })], profile({ avoidFoodIds: ['f-x'] }), 'breakfast', on)).toHaveLength(0);
    expect(filterRecipes([recipe({ costPerServing: 400, id: 'nope' })], profile({ neverRecipeIds: ['nope'] }), 'breakfast', on)).toHaveLength(0);
    expect(filterRecipes([recipe({ costPerServing: 400, status: 'draft' })], profile(), 'breakfast', on)).toHaveLength(0);
  });
});

describe('dietFits and isDislikeActive (shared with the day builder)', () => {
  it('dietFits follows the diet rules', () => {
    expect(dietFits({ dietType: 'veg', jainSafe: false }, { dietType: 'veg' })).toBe(true);
    expect(dietFits({ dietType: 'egg', jainSafe: false }, { dietType: 'veg' })).toBe(false);
    expect(dietFits({ dietType: 'veg', jainSafe: false }, { dietType: 'jain' })).toBe(false);
    expect(dietFits({ dietType: 'veg', jainSafe: true }, { dietType: 'jain' })).toBe(true);
  });
  it('isDislikeActive: 41 days is active, 42 days is over', () => {
    expect(isDislikeActive({ recipeId: 'r', dislikedAt: daysAgo(41) }, NOW)).toBe(true);
    expect(isDislikeActive({ recipeId: 'r', dislikedAt: daysAgo(42) }, NOW)).toBe(false);
  });
});
