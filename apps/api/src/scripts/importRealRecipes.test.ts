import { describe, expect, it } from 'vitest';
import type { FoodWeight } from '@eat2goal/shared';
import { readDataFile } from './checkRecipes.js';
import { convertDish, findDuplicates, preview, type RealRecipe } from './importRealRecipes.js';

// Mock dishes and weights.
const dish = (over: Partial<RealRecipe>): RealRecipe => ({
  localName: 'Test Dal', englishName: 'Test', state: 'Punjab', region: 'North', sourceServings: '4', mainIngredients: ['toor dal 200 g'],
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

describe('usdaWeights.json', () => {
  it('has USDA grams only with a USDA food, and each name once', async () => {
    const { weights } = await readDataFile<{ weights: (FoodWeight & { fdcId?: number })[] }>('usdaWeights');
    expect(weights.filter((w) => Object.keys(w.grams).length > 0 && !w.fdcId).map((w) => w.food)).toEqual([]);
    const names = weights.flatMap((w) => w.names);
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
  });
});
