import { beforeAll, describe, expect, it } from 'vitest';
import { allergensFromName, foodInputSchema, type Allergen, type FoodInput } from '@eat2goal/shared';
import { checkFoods, checkRecipes, readDataFile, type FileRecipe, type RecipeCheck } from './checkRecipes.js';

let foods: FoodInput[];
let recipes: FileRecipe[];
let checks: RecipeCheck[];

beforeAll(async () => {
  foods = foodInputSchema.array().parse(await readDataFile('foods'));
  recipes = await readDataFile<FileRecipe[]>('recipes');
  checks = checkRecipes(recipes, foods);
});

const shortName = (name: string) => name.split(' (')[0]!;
const check = (name: string) => checks.find((c) => shortName(c.name) === name)!;

/** Written by hand, dish by dish. g gluten, k milk (curd), m mustard, p peanut, s soy, t sesame. Includes masala that is only "not sure". */
const EXPECTED: Record<string, string> = {
  'Chicken Curry': 'gm', 'Santra Juice': '', 'Seb Juice': '',
  // Breakfast
  'Besan Chilla with Dahi': 'gkm', 'Tofu Bhurji with Roti': 'gms', 'Soya Besan Chilla': 'gms', 'Soya Upma': 'gms', 'Soya Pesarattu': 'gms',
  'Oats Idli with Sambar': 'gm', 'Idli Sambar': 'gm', 'Dosa with Peanut Chutney': 'gmp', 'Soya Thalipeeth with Dahi': 'gkmst', 'Moong Soya Dhirde': 'gms',
  'Dahi Oats': 'gk', 'Masala Oats with Soya': 'gms', 'Peanut Banana Oats': 'gp', 'Moong Chilla with Dahi': 'gkm', 'Pesarattu with Dahi': 'gkm',
  'Moong Besan Dhirde with Dahi': 'gkm', 'Masoor Chilla': 'gm', 'Low-Fat Dahi with Kela': 'gk', 'Thalipeeth with Peanut Chutney': 'gmpt', 'Moongphali Uttapam': 'gmp',
  // Lunch and dinner
  'Soya Curry with Roti': 'gms', 'Soya Matar with Roti': 'gms', 'Matar Tofu with Roti': 'gms', 'Rajma Soya with Rice': 'gms', 'Masoor Palak Tofu with Rice': 'gms',
  'Soya Kadhi with Rice': 'gkms', 'Soya Sambar with Rice': 'gms', 'Soya Cabbage Kootu with Rice': 'gms', 'Adai with Dahi': 'gkm', 'Tofu Beans Poriyal with Rice': 'gms',
  'Soya Thayir Sadam': 'gkms', 'Bisi Bele Bath': 'gm', 'Tofu Sambar with Rice': 'gms', 'Chana Kuzhambu with Rice': 'gm', 'Soya Rassa with Bhakri': 'gmst',
  'Chawli Soya Usal with Poli': 'gmst', 'Soya Amti with Rice': 'gmst', 'Soya Pithla with Bhakri': 'gms', 'Tofu Kobi Bhaji with Poli': 'gms',
  'Rajma Chawal with Dahi': 'gkm', 'Moong Palak with Roti and Dahi': 'gkm', 'Chana Palak with Dahi': 'gkm', 'Kadhi Chawal': 'gkm', 'Moong Palak Dal with Roti': 'gm',
  'Rajma Palak with Roti': 'gm', 'Keerai Kootu with Dahi': 'gkm', 'Sambar Sadam with Dahi': 'gkm', 'Paruppu Usili with Rice': 'gm', 'Thayir Sadam': 'gkm',
  'Chawli Usal with Bhakri and Dahi': 'gkmt', 'Pithla Bhakri with Dahi': 'gkm', 'Masoor Amti with Bhaat': 'gmt', 'Rajma Chawal': 'gm', 'Chana Palak with Roti': 'gm',
  'Verkadalai Paruppu Sadam': 'gmp', 'Shengdana Amti with Bhaat': 'gmpt', 'Chawli Usal with Poli': 'gmt',
  // Snacks
  'Soya Chaat': 'gs', 'Tofu Tikka': 'gkms', 'Soya Sundal': 'gms', 'Moong Kosambari': 'gm', 'Verkadalai Sundal': 'gmp', 'Kakdi Dahi Koshimbir': 'gkm',
  'Soya Kakdi Bhel': 'gs', 'Besan Dhokla': 'gkmt', 'Chana Dahi Chaat': 'gk', 'Palak Raita': 'gkm', 'Chana Sundal': 'gm', 'Moong Shengdana Usal': 'gmpt',
  // Plain fruit
  Amrud: '', Papita: '', Seb: '', Santra: '', Tarbooz: '',
};
const LETTERS: Record<string, Allergen> = { g: 'gluten', k: 'milk', m: 'mustard', p: 'peanut', s: 'soy', t: 'sesame' };

describe('allergens of the sample recipes', () => {
  it('every new dish has exactly the allergens written down for it', () => {
    const added = recipes.filter((r) => !r.previousName).map((r) => shortName(r.name));
    expect(Object.keys(EXPECTED).sort()).toEqual([...added].sort());
    for (const [name, letters] of Object.entries(EXPECTED)) {
      expect(check(name).computed.allergens, name).toEqual([...letters].map((l) => LETTERS[l]!).sort());
    }
  });

  it('every recipe, old and new, says what its masala is', () => {
    expect(recipes).toHaveLength(146);
    for (const recipe of recipes) expect(Array.isArray(recipe.seasonings), recipe.name).toBe(true);
  });

  it('every food has at least the allergens its name says', () => {
    for (const food of foods) expect(food.allergens, food.name).toEqual(expect.arrayContaining(allergensFromName(food.name)));
  });

  it('soya in a dish is always in its name, so nobody eats it by surprise', () => {
    for (const { name, computed } of checks) expect(/soya|tofu/i.test(name), name).toBe(computed.allergens.includes('soy'));
  });
});

describe('Jain: curd with dal, besan or soya', () => {
  it.each(['Soya Kadhi with Rice', 'Adai with Dahi', 'Besan Dhokla', 'Soya Thayir Sadam', 'Tofu Tikka'])('%s is not Jain-safe, only because of that mix', (name) => {
    expect(check(name).computed.jainSafe).toBe(false);
    expect(check(name).notJain).toEqual(['curd with dal, besan or soya']);
  });

  it('no Jain-safe recipe, old or new, has the mix or a root vegetable', () => {
    const safe = checks.filter((c) => c.computed.jainSafe);
    expect(safe.length).toBeGreaterThanOrEqual(60);
    for (const { name, notJain } of safe) expect(notJain, name).toEqual([]);
    for (const { name, computed, notJain } of checks) expect(computed.jainSafe, name).toBe(notJain.length === 0);
    for (const recipe of recipes) {
      const names = recipe.ingredients.map((i) => i.foodName).join(', ');
      if (/Curd/.test(names) && /Dal|Besan|Chana|Rajma|Chawli|Soya|Tofu|Peas/.test(names)) expect(check(shortName(recipe.name)).computed.jainSafe, recipe.name).toBe(false);
    }
  });
});

describe('numbers', () => {
  it('calories match protein, carbs and fat in every food', () => {
    expect(checkFoods(foods)).toEqual([]);
  });

  it('finds a food and a recipe with odd numbers', () => {
    const bad = { ...foods[0]!, name: 'Odd', per100g: { kcal: 300, protein: 2, carbs: 10, fat: 1, fibre: 0 } };
    expect(checkFoods([bad])).toHaveLength(1);
    const [ghee] = checkRecipes([{ name: 'Ghee only', ingredients: [{ foodName: 'Ghee', rawGrams: 20 }], mealTypes: ['snack'], regions: [] }], foods);
    expect(ghee!.odd).toHaveLength(2);
    expect(ghee!.unsure).toEqual(['masala is not recorded']);
  });
});
