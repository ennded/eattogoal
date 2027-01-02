import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { computeRecipeNutrition, foodInputSchema, type FoodWeight } from '@eat2goal/shared';
import { readDataFile, type FileRecipe } from './checkRecipes.js';
import { convertDish, findDuplicates, linkSameDish, preview, realRecipeSchema, toRow, type RealRecipe, type RealRecipeRow } from './importRealRecipes.js';
import { dishSafety } from './realRecipeSafety.js';
import { SIDE_BREADS, mealTypesFor, regionsFor, sideFor } from './realRecipeSides.js';

// Mock dishes and weights.
const dish = (over: Partial<RealRecipe>): RealRecipe => ({
  localName: 'Test Dal', englishName: 'Test', state: 'Punjab', region: 'North', meals: ['lunch', 'dinner'], sourceServings: '4', mainIngredients: ['toor dal 200 g'],
  spices: [], useTag: 'Ready to use', diet: 'veg', allergyWords: [], sourceName: 'Mock kitchen', sourceUrl: 'https://example.com/dal', ...over,
});
const WEIGHTS: (FoodWeight & { fdcId?: number })[] = [
  { food: 'Toor Dal', names: ['toor dal'], grams: { cup: 200 }, fdcId: 1 },
  { food: 'Sunflower Oil', names: ['oil'], grams: { tbsp: 14 } },
  { food: 'Garlic', names: ['garlic'], grams: { clove: 3 }, fdcId: 2 },
  { food: 'Ginger', names: ['ginger'], grams: { tsp: 2 }, estimates: { inch: 6 } },
  { food: 'Methi', names: ['methi'], grams: {}, waiting: 'no data' },
  { food: 'Curd', names: ['curd'], grams: { cup: 240 } },
];

describe('convertDish', () => {
  it('divides the raw grams by the people, with the middle of a range', () => {
    const result = convertDish(dish({ sourceServings: '4-6', mainIngredients: ['toor dal 1 cup', 'ghee or oil 2-3 tbsp'] }), WEIGHTS);
    expect(result.people).toBe(5);
    expect(result.ingredients).toEqual([{ food: 'Toor Dal', rawGrams: 40 }, { food: 'Sunflower Oil', rawGrams: 7 }]);
    expect(result.problems).toEqual([]);
  });

  it('adds up a food that is listed twice', () => {
    expect(convertDish(dish({ mainIngredients: ['toor dal 200 g', 'toor dal 1 cup'] }), WEIGHTS).ingredients).toEqual([{ food: 'Toor Dal', rawGrams: 100 }]);
  });

  it('also reads ginger and garlic from the spices, but not dry ginger', () => {
    const result = convertDish(dish({ spices: ['garlic 4 cloves', 'ginger 1 inch', 'dry ginger powder 1 tsp', 'turmeric 1 tsp'] }), WEIGHTS);
    expect(result.ingredients).toContainEqual({ food: 'Garlic', rawGrams: 3 });
    expect(result.ingredients).toContainEqual({ food: 'Ginger', rawGrams: 1.5 });
    expect(result.estimates).toEqual(['1 inch ginger = 6 g']);
    expect(result.ingredients).toHaveLength(3);
  });

  it('asks when the number of people is not clear', () => {
    const result = convertDish(dish({ sourceServings: 'not given' }), WEIGHTS);
    expect(result.ingredients).toEqual([]);
    expect(result.problems[0]!.text).toBe('serves not given');
  });

  it('flags an odd portion and changes nothing', () => {
    const big = convertDish(dish({ sourceServings: '1', mainIngredients: ['toor dal 200 g', 'oil 3 tbsp'] }), WEIGHTS);
    expect(big.odd).toEqual(['42 g oil or ghee', '200 g dry grain and dal']);
    expect(big.ingredients[0]!.rawGrams).toBe(200);
    expect(convertDish(dish({ mainIngredients: ['toor dal 40 g'] }), WEIGHTS).odd).toEqual(['only 10 g in total']);
  });
});

describe('findDuplicates', () => {
  const ours = ['Palak Paneer (Spinach)', 'Palak Paneer with Roti (Spinach, Flatbread)', 'Masale Bhaat (Rice)', 'Soya Curry with Roti', 'Moong Kosambari (Salad)', 'Tofu Sambar with Rice'];
  it('finds the same dish with another bread, spelling or name', () => {
    expect(findDuplicates('Palak Paneer', ours)).toEqual(ours.slice(0, 2));
    expect(findDuplicates('Masale Bhat', ours)).toEqual([ours[2]]);
    expect(findDuplicates('Soya Chunks Curry', ours)).toEqual([ours[3]]);
    expect(findDuplicates('Kosambari', ours)).toEqual([ours[4]]);
  });
  it('a dish with another main food is not the same dish', () => {
    expect(findDuplicates('Sambar', ours)).toEqual([]);
    expect(findDuplicates('Palak', ours)).toEqual([]);
  });
});

describe('preview', () => {
  it('sorts the dishes into the four lists and skips the other tags', () => {
    const result = preview(
      [
        dish({ localName: 'Garlic Dal', mainIngredients: ['toor dal 200 g', 'garlic 4 cloves'] }),
        dish({ localName: 'Ginger Dal', mainIngredients: ['toor dal 200 g', 'ginger 1 bunch'] }),
        dish({ localName: 'Methi Dal', mainIngredients: ['toor dal 200 g', 'methi 1 bunch'] }),
        dish({ localName: 'Avial' }),
        dish({ localName: 'Other', useTag: 'Not for daily plans' }),
      ],
      WEIGHTS, ['Toor Dal'], ['Garlic Dal with Roti'],
    );
    expect(result.ready.map((d) => d.recipe.localName)).toEqual(['Garlic Dal']);
    expect(result.needInput.map((d) => d.recipe.localName)).toEqual(['Ginger Dal']);
    expect(result.waiting.map((d) => d.recipe.localName)).toEqual(['Methi Dal']);
    expect(result.missingFoods).toEqual([{ food: 'Garlic', dishes: ['Garlic Dal'], fdcId: 2 }, { food: 'Ginger', dishes: ['Ginger Dal'] }, { food: 'Methi', dishes: ['Methi Dal'] }]);
    expect(result.duplicates).toEqual([{ dish: 'Garlic Dal', ours: ['Garlic Dal with Roti'] }]);
  });
});

describe('regionsFor', () => {
  it.each([
    ['Gujarat', 'West', ['west_indian', 'gujarati']], ['Goa', 'West', ['west_indian', 'pan_indian']], ['Rajasthan', 'North', ['north_indian', 'west_indian']], ['Maharashtra', 'Maharashtra', ['maharashtrian']],
    ['West Bengal', 'East', ['east_indian', 'bengali']], ['Bihar', 'East', ['east_indian', 'pan_indian']], ['Assam', 'North-East', ['east_indian', 'pan_indian']],
    ['Madhya Pradesh', 'Central', ['north_indian']], ['Punjab', 'North', ['north_indian', 'punjabi']], ['Kerala', 'South', ['south_indian']], ['Modern foods', 'All', ['pan_indian']],
  ])('%s, %s: %j', (state, region, expected) => expect(regionsFor({ state, region })).toEqual(expected));

  it('the saved file has both new regions, and the older ones stay', async () => {
    const saved = await readDataFile<RealRecipeRow[]>('realRecipes');
    const count = (region: string) => saved.filter((r) => r.regions.includes(region)).length;
    expect([count('west_indian'), count('east_indian'), count('gujarati'), count('bengali'), count('pan_indian')]).toEqual([14, 7, 5, 3, 20]);
  });
});

describe('sideFor', () => {
  const at = (localName: string, state: string, region = 'x', meals = ['lunch', 'dinner']) => sideFor({ localName, state, region, meals });
  it.each([
    ['Pithla', 'Maharashtra', 'West', 'bhakri'], ['Tomato Bhaji', 'Maharashtra', 'West', 'poli'], ['Masoor Palak', 'Maharashtra', 'West', 'rice'],
    ['Sambar', 'Tamil Nadu', 'South', 'rice'], ['Taushem Tondak', 'Goa', 'West', 'rice'], ['Dalma', 'Odisha', 'East', 'rice'], ['Aloo Konir Dom', 'Assam', 'North-East', 'rice'],
    ['Aloo Gobi', 'Punjab', 'North', 'roti'], ['Test', 'Haryana', 'North', 'roti'], ['Panchmel Dal', 'Rajasthan', 'North', 'roti'], ['Test', 'Gujarat', 'West', 'roti'],
    ['Malwa Dal', 'Madhya Pradesh', 'Central', 'roti'], ['Banarasi Gobhi', 'Uttar Pradesh', 'North', 'roti'], ['Aloo ke Gutke', 'Uttarakhand', 'North', 'roti'], ['Test', 'Delhi', 'North', 'roti'],
    ['Gujarati Dal', 'Gujarat', 'West', 'rice'], ['Rajasthani Kadhi', 'Rajasthan', 'North', 'rice'],
  ])('%s from %s: %s, %s', (name, state, region, side) => expect(at(name, state, region)).toBe(side));

  it('the side of one dish wins over its state: rajma is with rice', () => {
    expect(at('Kala Chana', 'Punjab', 'North')).toBe('roti');
    expect(at('Rajma', 'Punjab', 'North')).toBe('rice');
    expect(at('Moong Dal Tadka', 'All India (common)', 'All India')).toBe('rice');
    expect(at('Aloo Chokha', 'Bihar', 'East')).toBe('roti');
    expect(at('Moongachi Usali', 'Goa', 'West')).toBe('poli');
  });
  it('no side for breakfasts, snacks, salads and full rice dishes', () => {
    expect(at('Kanda Pohe', 'Maharashtra', 'West', ['breakfast'])).toBeUndefined();
    expect(at('Rajma Sundal', 'Tamil Nadu', 'South', ['snack'])).toBeUndefined();
    expect(at('Kosambari', 'Karnataka', 'South')).toBeUndefined();
    expect(at('Tehri', 'Uttar Pradesh', 'North')).toBeUndefined();
  });
  it('the bhurjis, akuri and usal are also a breakfast', async () => {
    const saved = await readDataFile<RealRecipeRow[]>('realRecipes');
    const both = saved.filter((r) => r.mainSide && r.mealTypes.includes('breakfast'));
    expect(both.map((r) => [r.name.split(' (')[0], r.mainSide, r.mealTypes])).toEqual(expect.arrayContaining([
      ['Moong or Matki Usal', 'poli', ['breakfast', 'lunch', 'dinner']], ['Paneer Bhurji', 'roti', ['breakfast', 'dinner']],
      ['Anda Bhurji', 'roti', ['breakfast', 'dinner']], ['Akuri', 'roti', ['breakfast', 'dinner']],
      ['Tofu Bhurji', 'roti', ['breakfast', 'lunch', 'dinner']],
    ]));
    expect(both).toHaveLength(5);
  });
  it('any other dish with a side is for lunch and dinner only', () => {
    expect(mealTypesFor({ localName: 'Kadala Curry', state: 'Kerala', region: 'South', meals: ['breakfast', 'lunch'] })).toEqual(['lunch']);
  });
  it('stops at a state or a Maharashtra dish without a rule', () => {
    expect(() => at('New dish', 'Atlantis')).toThrow('no side rule');
    expect(() => at('New dish', 'Maharashtra')).toThrow('choose bhakri');
  });
});

describe('linkSameDish', () => {
  const text = '[\r\n  {\r\n    "name": "Rajma Chawal (Beans)",\r\n    "ingredients": []\r\n  }\r\n]';
  it('adds the link, keeps the layout, and does nothing the second time', () => {
    const links = new Map([['Rajma Chawal (Beans)', 'rajma']]);
    const linked = linkSameDish(text, links);
    expect(linked).toBe(text.replace('(Beans)",', '(Beans)",\r\n    "sameDish": "rajma",'));
    expect(linkSameDish(linked, links)).toBe(linked);
    expect(() => linkSameDish(text, new Map([['Gone', 'x']]))).toThrow('not found once');
  });
});

describe('realRecipes.json', () => {
  it('is what the script makes now, with the same allergens, diet and Jain as the check of the source', async () => {
    const foods = foodInputSchema.array().parse(await readDataFile('foods'));
    const { weights } = await readDataFile<{ weights: (FoodWeight & { fdcId?: number })[] }>('usdaWeights');
    const ours = await readDataFile<(FileRecipe & { sameDish?: string })[]>('recipes');
    const saved = await readDataFile<RealRecipeRow[]>('realRecipes');
    const all = realRecipeSchema.array().parse(JSON.parse(await readFile(new URL('../../../../data/real-recipes.json', import.meta.url), 'utf-8')));
    const result = preview(all, weights, foods.map((f) => f.name), ours.map((r) => r.name));
    const byName = Object.fromEntries(foods.map((f) => [f.name, f]));
    const versions = new Map(result.duplicates.map((d) => [d.dish, d.ours]));
    const dishes = result.ready.filter((d) => !SIDE_BREADS.includes(d.recipe.localName));
    expect(saved).toEqual(dishes.map((d) => toRow(d, versions.get(d.recipe.localName) ?? [], new Set(Object.keys(byName)))));

    dishes.forEach((dish, i) => {
      const row = saved[i]!;
      const computed = computeRecipeNutrition({ ingredients: row.ingredients.map((x) => ({ foodId: x.foodName, rawGrams: x.rawGrams })), seasonings: row.seasonings }, byName);
      const safety = dishSafety(dish, byName);
      expect(computed.allergens, row.name).toEqual(expect.arrayContaining(safety.allergens));
      expect([computed.dietType, computed.jainSafe], row.name).toEqual([safety.dietType, safety.notJain.length === 0]);
    });

    // "Only if the user picks it": six dishes, each with its food and source. Three wait for an amount that has no source.
    const special = saved.filter((r) => r.onlyIfPicked);
    expect(Object.fromEntries(special.map((r) => [r.name.split(' (')[0], r.onlyIfPicked]))).toEqual({
      'Masala Oats': 'Oats', 'Overnight Oats': 'Oats', 'Tofu Bhurji': 'Tofu', 'Avocado Toast': 'Avocado', 'Quinoa Upma': 'Quinoa', 'Peanut Butter Banana Smoothie': 'Peanut Butter',
    });
    for (const row of special) {
      expect(row.source, row.name).toBeTruthy();
      expect(row.ingredients.find((i) => i.foodName === row.onlyIfPicked)?.rawGrams, row.name).toBeGreaterThan(0);
    }
    expect(all.filter((r) => r.useTag === 'Only if the user picks it' && !special.some((s) => s.name.startsWith(`${r.localName} (`))).map((r) => r.localName).sort()).toEqual(['Avocado Paratha', 'Homemade Muesli', 'Oats Chilla']);

    // Each link has a home recipe and at least one of ours.
    const keys = (rows: { sameDish?: string }[]) => [...new Set(rows.flatMap((r) => r.sameDish ?? []))].sort();
    expect(keys(saved)).toHaveLength(19);
    expect(keys(ours)).toEqual(keys(saved));
  });

  it('brinjal is not Jain', async () => {
    const saved = await readDataFile<RealRecipeRow[]>('realRecipes');
    const foods = Object.fromEntries(foodInputSchema.array().parse(await readDataFile('foods')).map((f) => [f.name, f]));
    const withBrinjal = saved.filter((r) => r.ingredients.some((i) => i.foodName === 'Brinjal'));
    expect(withBrinjal).toHaveLength(6);
    for (const r of withBrinjal) expect(computeRecipeNutrition({ ingredients: r.ingredients.map((i) => ({ foodId: i.foodName, rawGrams: i.rawGrams })) }, foods).jainSafe, r.name).toBe(false);
  });
});

describe('usdaWeights.json', () => {
  it('has USDA grams only with a USDA food, and each name once', async () => {
    const { weights } = await readDataFile<{ weights: (FoodWeight & { fdcId?: number })[] }>('usdaWeights');
    expect(weights.filter((w) => Object.keys(w.grams).length > 0 && !w.fdcId).map((w) => w.food)).toEqual([]);
    const names = weights.flatMap((w) => w.names);
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
  });
});
