import { describe, expect, it } from 'vitest';
import { mainProteinSource, proteinSourceOfFood } from './proteinSource.js';
import { SCORE_WEIGHTS, averageCostPerServing, proteinPer100Kcal, scoreRecipe, type ScoreContext } from './score.js';
import type { FoodLookup, PlannerRecipe } from './types.js';

const foods: FoodLookup = {
  rice: { name: 'Rice', proteinPer100g: 2.7 },
  atta: { name: 'Wheat Flour (Atta)', proteinPer100g: 12 },
  toor: { name: 'Toor Dal', proteinPer100g: 7 },
  chana: { name: 'Chickpeas (Chana)', proteinPer100g: 8.9 },
  paneer: { name: 'Paneer', proteinPer100g: 18 },
  curd: { name: 'Curd', proteinPer100g: 3.5 },
  egg: { name: 'Egg', proteinPer100g: 13 },
  soya: { name: 'Soya Chunks', proteinPer100g: 52 },
  chicken: { name: 'Chicken Breast', proteinPer100g: 31 },
  ghee: { name: 'Ghee', proteinPer100g: 0 },
};

function recipe(overrides: Partial<PlannerRecipe> = {}): PlannerRecipe {
  return {
    id: 'r1',
    name: 'Dal rice',
    ingredients: [
      { foodId: 'rice', rawGrams: 80 },
      { foodId: 'toor', rawGrams: 40 },
    ],
    mealTypes: ['lunch'],
    regions: ['north_indian'],
    styles: ['home'],
    tags: [],
    status: 'approved',
    dietType: 'veg',
    jainSafe: false,
    allergens: [],
    costPerServing: 30,
    nutrition: { kcal: 400, protein: 20, carbs: 60, fat: 8, fibre: 6 }, // 5 g protein per 100 kcal
    ...overrides,
  };
}

function ctx(overrides: Partial<ScoreContext> = {}): ScoreContext {
  return {
    slot: 'lunch',
    mainGoal: 'eat_healthy',
    addOns: [],
    likedRecipeIds: [],
    skippedRecipeIds: [],
    recentMeals: [],
    proteinSourcesToday: [],
    foods,
    ...overrides,
  };
}

const score = (r: PlannerRecipe, c: ScoreContext) => scoreRecipe(r, c).score;
const base = score(recipe(), ctx());

describe('cheaper plan', () => {
  it('low-cost dishes score higher only when it is asked for', () => {
    const cheap = recipe({ id: 'cheap', costPerServing: 15 });
    const dear = recipe({ id: 'dear', costPerServing: 45 });
    expect(score(cheap, ctx())).toBe(score(dear, ctx()));
    const lowCost = ctx({ lowCostAverage: 30 / 400 });
    expect(score(cheap, lowCost) - score(dear, lowCost)).toBeCloseTo(SCORE_WEIGHTS.lowCost);
  });
});

describe('mainProteinSource', () => {
  it('picks the ingredient with the most protein grams, not the most raw grams', () => {
    // Rice 200 g gives 5.4 g protein. Paneer 50 g gives 9 g protein.
    const r = recipe({ ingredients: [{ foodId: 'rice', rawGrams: 200 }, { foodId: 'paneer', rawGrams: 50 }] });
    expect(mainProteinSource(r, foods)).toBe('paneer');
  });
  it.each([
    ['paneer', 'paneer'],
    ['toor', 'dal'],
    ['chana', 'chana'],
    ['curd', 'curd'],
    ['egg', 'egg'],
    ['soya', 'soya'],
    ['chicken', 'other'],
  ])('%s gives %s', (foodId, expected) => {
    expect(mainProteinSource(recipe({ ingredients: [{ foodId, rawGrams: 100 }] }), foods)).toBe(expected);
  });
  it('groups foods by name words', () => {
    expect(proteinSourceOfFood('Chana Dal')).toBe('chana'); // chana wins over dal
    expect(proteinSourceOfFood('Moong Dal')).toBe('dal');
    expect(proteinSourceOfFood('Soy chunks')).toBe('soya');
    expect(proteinSourceOfFood('Greek yogurt')).toBe('curd');
    expect(proteinSourceOfFood('Besan')).toBe('chana');
    expect(proteinSourceOfFood('Rice')).toBe('other');
  });
  it('returns other when there is no known protein', () => {
    expect(mainProteinSource(recipe({ ingredients: [{ foodId: 'ghee', rawGrams: 10 }] }), foods)).toBe('other');
    expect(mainProteinSource(recipe({ ingredients: [{ foodId: 'unknown', rawGrams: 100 }] }), foods)).toBe('other');
    expect(mainProteinSource(recipe({ ingredients: [] }), foods)).toBe('other');
  });
  it('ignores unknown foods but still uses the known ones', () => {
    const r = recipe({ ingredients: [{ foodId: 'unknown', rawGrams: 500 }, { foodId: 'egg', rawGrams: 50 }] });
    expect(mainProteinSource(r, foods)).toBe('egg');
  });
});

describe('scoreRecipe: protein', () => {
  it('a higher protein per 100 kcal scores higher', () => {
    const lean = recipe({ nutrition: { kcal: 400, protein: 40, carbs: 40, fat: 8, fibre: 4 } });
    expect(score(lean, ctx())).toBeGreaterThan(base);
  });
  it('is exactly weight x protein per 100 kcal when nothing else applies', () => {
    expect(proteinPer100Kcal(recipe())).toBeCloseTo(5, 6);
    expect(base).toBeCloseTo(5 * SCORE_WEIGHTS.proteinPer100Kcal.eat_healthy, 6);
  });
  it('counts more for build muscle than for eat healthy', () => {
    expect(score(recipe(), ctx({ mainGoal: 'build_muscle' }))).toBeGreaterThan(base);
  });
  it('the More protein add-on raises the weight too', () => {
    expect(score(recipe(), ctx({ addOns: ['more_protein'] }))).toBeGreaterThan(base);
  });
  it('the add-on never lowers a weight that is already higher', () => {
    const higher = { ...SCORE_WEIGHTS };
    expect(higher.proteinPer100KcalMoreProteinAddOn).toBeGreaterThanOrEqual(SCORE_WEIGHTS.proteinPer100Kcal.build_muscle);
    expect(score(recipe(), ctx({ mainGoal: 'build_muscle', addOns: ['more_protein'] }))).toBeCloseTo(score(recipe(), ctx({ mainGoal: 'build_muscle' })), 6);
  });
  it('a recipe with 0 kcal gets 0 protein points instead of a crash', () => {
    const r = recipe({ nutrition: { kcal: 0, protein: 10, carbs: 0, fat: 0, fibre: 0 } });
    expect(proteinPer100Kcal(r)).toBe(0);
    expect(score(r, ctx())).toBe(0);
  });
});

describe('scoreRecipe: liked', () => {
  it('adds a big plus', () => {
    expect(score(recipe(), ctx({ likedRecipeIds: ['r1'] }))).toBeCloseTo(base + SCORE_WEIGHTS.liked, 6);
  });
  it('ignores other recipes that were liked', () => {
    expect(score(recipe(), ctx({ likedRecipeIds: ['other'] }))).toBeCloseTo(base, 6);
  });
});

describe('scoreRecipe: pantry', () => {
  it('no pantry (or an empty one) gives no pantry points', () => {
    expect(score(recipe(), ctx({ pantry: [] }))).toBeCloseTo(base, 6);
    expect(scoreRecipe(recipe(), ctx()).reasons.some((r) => r.factor === 'pantry')).toBe(false);
  });
  it('using a pantry item adds points', () => {
    expect(score(recipe(), ctx({ pantry: [{ foodId: 'toor', stockGrams: 500 }] }))).toBeGreaterThan(base);
  });
  it('more stock gives more points', () => {
    const little = score(recipe(), ctx({ pantry: [{ foodId: 'toor', stockGrams: 100 }] }));
    const lot = score(recipe(), ctx({ pantry: [{ foodId: 'toor', stockGrams: 400 }] }));
    expect(lot).toBeGreaterThan(little);
    expect(little).toBeGreaterThan(base);
  });
  it('stock above the full level adds no extra', () => {
    const full = score(recipe(), ctx({ pantry: [{ foodId: 'toor', stockGrams: 500 }] }));
    const more = score(recipe(), ctx({ pantry: [{ foodId: 'toor', stockGrams: 5000 }] }));
    expect(more).toBeCloseTo(full, 6);
  });
  it('an empty stock (0 g) or an item the recipe does not use adds nothing', () => {
    expect(score(recipe(), ctx({ pantry: [{ foodId: 'toor', stockGrams: 0 }] }))).toBeCloseTo(base, 6);
    expect(score(recipe(), ctx({ pantry: [{ foodId: 'paneer', stockGrams: 500 }] }))).toBeCloseTo(base, 6);
  });
  it('several items add up, but never above the cap', () => {
    const r = recipe({ ingredients: ['a', 'b', 'c', 'd', 'e'].map((foodId) => ({ foodId, rawGrams: 10 })) });
    const pantry = ['a', 'b', 'c', 'd', 'e'].map((foodId) => ({ foodId, stockGrams: 500 }));
    const withPantry = score(r, ctx({ pantry }));
    const without = score(r, ctx());
    expect(withPantry - without).toBeCloseTo(SCORE_WEIGHTS.pantryCap, 6);
  });
});

describe('scoreRecipe: cost', () => {
  it('cheaper than the slot average gives a small plus', () => {
    expect(score(recipe({ costPerServing: 30 }), ctx({ slotAverageCost: 40 }))).toBeCloseTo(base + SCORE_WEIGHTS.cheaperThanAverage, 6);
  });
  it('equal or dearer than the average gives nothing', () => {
    expect(score(recipe({ costPerServing: 40 }), ctx({ slotAverageCost: 40 }))).toBeCloseTo(base, 6);
    expect(score(recipe({ costPerServing: 50 }), ctx({ slotAverageCost: 40 }))).toBeCloseTo(base, 6);
  });
  it('no average known gives nothing', () => {
    expect(score(recipe(), ctx())).toBeCloseTo(base, 6);
  });
  it('averageCostPerServing averages, and handles an empty list', () => {
    expect(averageCostPerServing([recipe({ costPerServing: 10 }), recipe({ costPerServing: 30 })])).toBe(20);
    expect(averageCostPerServing([])).toBe(0);
  });
});

describe('scoreRecipe: style and region', () => {
  it('matching the food style adds points', () => {
    expect(score(recipe(), ctx({ foodStyle: 'home' }))).toBeCloseTo(base + SCORE_WEIGHTS.styleMatch, 6);
    expect(score(recipe(), ctx({ foodStyle: 'modern' }))).toBeCloseTo(base, 6);
  });
  it('matching the region adds points', () => {
    expect(score(recipe(), ctx({ region: 'north_indian' }))).toBeCloseTo(base + SCORE_WEIGHTS.regionMatch, 6);
    expect(score(recipe(), ctx({ region: 'bengali' }))).toBeCloseTo(base, 6);
    for (const region of ['west_indian', 'east_indian'] as const) expect(score(recipe({ regions: [region] }), ctx({ region }))).toBeCloseTo(base + SCORE_WEIGHTS.regionMatch, 6);
    // Saved before, cannot be picked any more: fewer points, but still some
    expect(score(recipe({ regions: ['west_indian', 'gujarati'] }), ctx({ region: 'gujarati' }))).toBeCloseTo(base + SCORE_WEIGHTS.regionMatchOlder, 6);
  });
});

describe('scoreRecipe: eaten recently', () => {
  it('eaten in the last 7 days is a big minus', () => {
    for (const daysAgo of [0, 3, 7]) {
      expect(score(recipe(), ctx({ recentMeals: [{ recipeId: 'r1', daysAgo }] }))).toBeCloseTo(base + SCORE_WEIGHTS.eatenLast7Days, 6);
    }
  });
  it('eaten 8 to 14 days ago is a small minus', () => {
    for (const daysAgo of [8, 14]) {
      expect(score(recipe(), ctx({ recentMeals: [{ recipeId: 'r1', daysAgo }] }))).toBeCloseTo(base + SCORE_WEIGHTS.eatenLast14Days, 6);
    }
    expect(SCORE_WEIGHTS.eatenLast14Days).toBeGreaterThan(SCORE_WEIGHTS.eatenLast7Days); // smaller minus
  });
  it('older than 14 days, or a different recipe, changes nothing', () => {
    expect(score(recipe(), ctx({ recentMeals: [{ recipeId: 'r1', daysAgo: 15 }] }))).toBeCloseTo(base, 6);
    expect(score(recipe(), ctx({ recentMeals: [{ recipeId: 'other', daysAgo: 1 }] }))).toBeCloseTo(base, 6);
  });
  it('eaten twice counts once, by the most recent time', () => {
    const meals = [{ recipeId: 'r1', daysAgo: 2 }, { recipeId: 'r1', daysAgo: 10 }];
    expect(score(recipe(), ctx({ recentMeals: meals }))).toBeCloseTo(base + SCORE_WEIGHTS.eatenLast7Days, 6);
  });
});

describe('scoreRecipe: same main protein source today', () => {
  it('is a minus when today already has that source', () => {
    expect(score(recipe(), ctx({ proteinSourcesToday: ['dal'] }))).toBeCloseTo(base + SCORE_WEIGHTS.sameProteinSourceToday, 6);
  });
  it('is nothing for a different source', () => {
    expect(score(recipe(), ctx({ proteinSourcesToday: ['paneer', 'egg'] }))).toBeCloseTo(base, 6);
  });
  it("'other' is not treated as the same source", () => {
    const r = recipe({ ingredients: [{ foodId: 'chicken', rawGrams: 100 }] });
    expect(score(r, ctx({ proteinSourcesToday: ['other'] }))).toBeCloseTo(score(r, ctx()), 6);
  });
});

describe('scoreRecipe: skipped or swapped away before', () => {
  it('is a big minus', () => {
    expect(score(recipe(), ctx({ skippedRecipeIds: ['r1'] }))).toBeCloseTo(base + SCORE_WEIGHTS.skippedBefore, 6);
    expect(Math.abs(SCORE_WEIGHTS.skippedBefore)).toBeGreaterThan(Math.abs(SCORE_WEIGHTS.eatenLast7Days));
  });
  it('other recipes are not affected', () => {
    expect(score(recipe(), ctx({ skippedRecipeIds: ['other'] }))).toBeCloseTo(base, 6);
  });
});

describe('scoreRecipe: reasons and repeatability', () => {
  it('the reasons add up to the score', () => {
    const result = scoreRecipe(recipe(), ctx({ likedRecipeIds: ['r1'], foodStyle: 'home', proteinSourcesToday: ['dal'], slotAverageCost: 99 }));
    expect(result.reasons.reduce((s, r) => s + r.points, 0)).toBeCloseTo(result.score, 9);
    expect(result.reasons.map((r) => r.factor).sort()).toEqual(['cheap', 'liked', 'protein', 'same_protein_today', 'style']);
  });
  it('gives the same answer every time', () => {
    const c = ctx({ likedRecipeIds: ['r1'], recentMeals: [{ recipeId: 'r1', daysAgo: 9 }] });
    expect(scoreRecipe(recipe(), c)).toEqual(scoreRecipe(recipe(), c));
  });
  it('does not change its inputs', () => {
    const c = ctx({ pantry: [{ foodId: 'toor', stockGrams: 100 }], recentMeals: [{ recipeId: 'r1', daysAgo: 1 }] });
    const copy = JSON.parse(JSON.stringify(c));
    scoreRecipe(recipe(), c);
    expect(c).toEqual(copy);
  });
  it('a good recipe beats a bad one: liked and lean beats skipped and recent', () => {
    const good = recipe({ id: 'good', nutrition: { kcal: 400, protein: 40, carbs: 40, fat: 8, fibre: 4 } });
    const bad = recipe({ id: 'bad' });
    const c = ctx({ likedRecipeIds: ['good'], skippedRecipeIds: ['bad'], recentMeals: [{ recipeId: 'bad', daysAgo: 2 }] });
    expect(score(good, c)).toBeGreaterThan(score(bad, c));
  });
});

describe('scoreRecipe: same main protein source earlier this week', () => {
  const each = SCORE_WEIGHTS.sameProteinSourceThisWeekEach;
  it('is a small minus for each earlier meal with that source', () => {
    expect(score(recipe(), ctx({ proteinSourcesThisWeek: ['dal'] }))).toBeCloseTo(base + each, 6);
    expect(score(recipe(), ctx({ proteinSourcesThisWeek: ['dal', 'paneer', 'dal'] }))).toBeCloseTo(base + 2 * each, 6);
  });
  it('never goes below the cap', () => {
    const many = Array<'dal'>(20).fill('dal');
    expect(score(recipe(), ctx({ proteinSourcesThisWeek: many }))).toBeCloseTo(base + SCORE_WEIGHTS.sameProteinSourceThisWeekCap, 6);
  });
  it('is nothing for a different source, an empty week, or no week at all', () => {
    expect(score(recipe(), ctx({ proteinSourcesThisWeek: ['paneer', 'egg'] }))).toBeCloseTo(base, 6);
    expect(score(recipe(), ctx({ proteinSourcesThisWeek: [] }))).toBeCloseTo(base, 6);
    expect(score(recipe(), ctx())).toBeCloseTo(base, 6);
  });
  it("'other' is not counted", () => {
    const r = recipe({ ingredients: [{ foodId: 'chicken', rawGrams: 100 }] });
    expect(score(r, ctx({ proteinSourcesThisWeek: ['other', 'other'] }))).toBeCloseTo(score(r, ctx()), 6);
  });
  it('shows up in the reasons', () => {
    const result = scoreRecipe(recipe(), ctx({ proteinSourcesThisWeek: ['dal'] }));
    expect(result.reasons.some((r) => r.factor === 'same_protein_week')).toBe(true);
  });
});

describe('fat', () => {
  const withFat = (fat: number) => recipe({ nutrition: { kcal: 400, protein: 20, carbs: 40, fat, fibre: 6 } });
  const fatPoints = (fat: number) => scoreRecipe(withFat(fat), ctx()).reasons.find((r) => r.factor === 'fat')?.points;
  it('does not matter up to 30% of the calories', () => {
    expect(fatPoints(8)).toBeUndefined();
    expect(fatPoints(13)).toBeUndefined();
  });
  it('costs points above 30%, more for more fat, with a limit', () => {
    expect(fatPoints(20)).toBeCloseTo(15 * SCORE_WEIGHTS.fatOverPerPercent, 5); // 45% from fat
    expect(fatPoints(40)).toBe(SCORE_WEIGHTS.fatOverCap);
  });
});
