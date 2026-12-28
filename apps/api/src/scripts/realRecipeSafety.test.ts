import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { allergensFromName, foodInputSchema, isJainExcludedFood, type FoodInput, type FoodNutritionSource, type FoodWeight } from '@eat2goal/shared';
import { readDataFile } from './checkRecipes.js';
import { convertDish, LEFT_OUT, preview, realRecipeSchema, type ConvertedDish, type RealRecipe } from './importRealRecipes.js';
import { dishSafety, fileAllergens, readSeasonings } from './realRecipeSafety.js';

const food = (name: string, extra: Partial<FoodNutritionSource> = {}): FoodNutritionSource => ({
  name, per100g: { kcal: 100, protein: 5, carbs: 10, fat: 2, fibre: 1 }, dietType: 'vegan', jainSafe: true, allergens: [], ...extra,
});
/** Mock foods with NOTHING ticked: the names alone must be enough. */
const FOODS = Object.fromEntries(['Rice', 'Rohu', 'Prawns', 'Cashews', 'Butter', 'Cream', 'Onion', 'Shallots', 'Garlic', 'Ginger', 'Curd', 'Besan (Gram Flour)'].map((name) => [name, food(name)]));
const safety = (foods: string[], spices: string[] = [], optional: { text: string; food?: string }[] = []) =>
  dishSafety({ recipe: { spices }, ingredients: foods.map((name) => ({ food: name, rawGrams: 10 })), optional }, FOODS);

describe('dishSafety: always caught, even when nobody ticked the food', () => {
  it.each([['Rohu', 'fish'], ['Prawns', 'shellfish'], ['Cashews', 'tree_nut'], ['Butter', 'milk'], ['Cream', 'milk']] as const)('%s is %s', (name, allergen) => {
    expect(safety(['Rice', name]).allergens).toEqual([allergen]);
    // ... as an optional food, with or without a row in the Food table, and among the spices
    expect(safety(['Rice'], [], [{ text: `${name} (optional)`, food: name }]).allergens).toEqual([allergen]);
    expect(safety(['Rice'], [], [{ text: `${name} 2 tbsp (optional)` }]).allergens).toEqual([allergen]);
    expect(safety(['Rice'], [`${name.toLowerCase()} 1 tbsp`]).allergens).toEqual([allergen]);
  });

  it.each(['Onion', 'Shallots', 'Garlic', 'Ginger'])('%s is never Jain-safe, wherever it is listed', (name) => {
    expect(safety(['Rice', name]).notJain).toEqual([name]);
    expect(safety(['Rice'], [], [{ text: `${name} (optional)`, food: name }]).notJain).toEqual([name]);
    expect(safety(['Rice'], [], [{ text: `${name} (optional)` }]).notJain).toHaveLength(1);
    expect(safety(['Rice'], [`${name.toLowerCase()} paste 1 tsp`]).notJain).toHaveLength(1);
  });

  it('hidden in a paste or a masala', () => {
    expect(safety(['Rice'], ['ginger-garlic paste 1 tbsp']).notJain).not.toEqual([]);
    expect(safety(['Rice'], ['Kashmiri masala powder 1 tsp']).notJain).toEqual(['Kashmiri masala']);
    expect(safety(['Rice'], ['dry ginger powder 1 tsp', 'kalonji 1 tsp', 'turmeric 1 tsp']).notJain).toEqual([]);
    expect(safety(['Curd', 'Besan (Gram Flour)']).notJain).toEqual(['Curd with dal, besan or soya']);
  });

  it('does not promise anything about a food it does not know', () => {
    expect(() => safety(['Mystery'])).toThrow(/unknown foodId/);
  });
});

describe('readSeasonings', () => {
  it('finds the masala, and "optional" or "or" is not sure', () => {
    expect(readSeasonings(['mustard seeds 1 tsp', 'hing 1 pinch (optional)', 'garam or goda masala 1 tsp', 'turmeric'])).toEqual([
      { id: 'mustard_seeds', sure: true }, { id: 'hing', sure: false }, { id: 'goda_masala', sure: false },
    ]);
    expect(readSeasonings(['panch phoron 1 tsp', 'sambar powder', 'bisi bele bath powder', 'jeeravan masala', 'chaat masala', 'sesame seeds']).map((s) => s.id).sort()).toEqual(
      ['bisi_bele_bath_powder', 'chaat_masala', 'jeeravan_masala', 'panch_phoron', 'sambar_powder', 'sesame_seeds'],
    );
  });
});

describe('the data files', () => {
  let foods: FoodInput[];
  let ready: ConvertedDish[];
  let all: RealRecipe[];
  let byName: Record<string, FoodInput>;
  beforeAll(async () => {
    foods = foodInputSchema.array().parse(await readDataFile('foods'));
    byName = Object.fromEntries(foods.map((f) => [f.name, f]));
    const { weights } = await readDataFile<{ weights: FoodWeight[] }>('usdaWeights');
    all = realRecipeSchema.array().parse(JSON.parse(await readFile(new URL('../../../../data/real-recipes.json', import.meta.url), 'utf-8')));
    ready = preview(all, weights, foods.map((f) => f.name), []).ready;
    expect(all.filter((r) => LEFT_OUT.includes(r.localName))).toHaveLength(LEFT_OUT.length);
    expect(convertDish(ready[0]!.recipe, weights).problems).toEqual([]);
  });

  it('every new food is unverified and has a source, and its ticked allergens and Jain flag agree with its name', () => {
    expect(foods.filter((f) => f.verified)).toEqual([]);
    for (const f of foods) {
      expect(f.allergens, f.name).toEqual(expect.arrayContaining(allergensFromName(f.name)));
      if (isJainExcludedFood(f.name)) expect(f.jainSafe, f.name).toBe(false);
      if (f.dietType === 'nonveg' || f.dietType === 'egg') expect(f.jainSafe, f.name).toBe(false);
    }
  });

  it('every ready dish has only foods we have', () => {
    expect(ready.length).toBeGreaterThan(90);
    for (const dish of ready) for (const i of dish.ingredients) expect(byName[i.food], `${dish.recipe.localName}: ${i.food}`).toBeDefined();
  });

  it('a dish whose text names onion, garlic, ginger or potato anywhere is not Jain-safe', () => {
    for (const dish of ready) {
      const text = [...dish.recipe.mainIngredients, ...dish.recipe.spices].join('; ').replace(/dry ginger/gi, '');
      if (/onion|shallot|garlic|ginger|potato|carrot/i.test(text)) expect(dishSafety(dish, byName).notJain, dish.recipe.localName).not.toEqual([]);
    }
  });

  it('no allergen of the file is lost, except where another ingredient was chosen', () => {
    // The file also counts the choice we do not use: "oil or ghee" is oil here, "any oil works" is plain oil, "or cashews" is not used.
    const choice = { milk: /oil[^,]*\bor\b[^,]*(ghee|butter)|(ghee|butter)[^,]*\bor\b[^,]*oil|oil, ghee/i, sesame: /any oil works|other oil/i, mustard: /mustard oil preferred/i, tree_nut: /\(or \d+ cashews\)/i };
    for (const dish of ready) {
      const { allergens } = dishSafety(dish, byName);
      const text = dish.recipe.mainIngredients.join('; ');
      for (const a of fileAllergens(dish.recipe.allergyWords)) {
        if (!allergens.includes(a)) expect(choice[a as keyof typeof choice]?.test(text), `${dish.recipe.localName}: ${a}`).toBe(true);
      }
    }
  });
});
