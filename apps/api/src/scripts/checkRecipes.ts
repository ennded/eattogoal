import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeRecipeNutrition,
  foodInputSchema,
  isJainExcludedFood,
  mixesCurdAndPulse,
  recipeSeasoningsSchema,
  type Allergen,
  type ComputedRecipeNutrition,
  type FoodInput,
  type RecipeSeasonings,
} from '@eat2goal/shared';

/**
 * Computes every recipe in data/recipes.json and data/realRecipes.json again from its ingredients and lists what a person should look at.
 * It reads only the files, never a database.
 *
 *   npm run check-recipes --workspace=@eat2goal/api
 */
export interface FileRecipe {
  name: string;
  previousName?: string;
  ingredients: { foodName: string; rawGrams: number }[];
  mealTypes: string[];
  regions: string[];
  seasonings?: RecipeSeasonings;
  /** Not planned or suggested any more. */
  hidden?: boolean;
}

export interface RecipeCheck {
  name: string;
  computed: ComputedRecipeNutrition;
  /** Numbers that look odd. Not always wrong: a laddoo has little protein. */
  odd: string[];
  /** Masala that may be in the dish, so the dish counts as having its allergens until someone checks. */
  unsure: string[];
  /** Why the dish is not Jain-safe. Empty: it is. */
  notJain: string[];
}

/** Calories from protein, carbs and fat should be close to the calories of the food. */
export const MAX_KCAL_DIFFERENCE = 0.15;
const MAX_FAT_SHARE = 0.45;
const MIN_PROTEIN_PER_100_KCAL = 3;

const kcalOf = (n: { protein: number; carbs: number; fat: number }) => 4 * n.protein + 4 * n.carbs + 9 * n.fat;

/** Foods where calories and macros do not match. Vegetables are left out: fibre makes the simple sum too high. */
export function checkFoods(foods: FoodInput[]): string[] {
  return foods
    .filter((f) => f.per100g.kcal >= 100 && Math.abs(kcalOf(f.per100g) / f.per100g.kcal - 1) > MAX_KCAL_DIFFERENCE)
    .map((f) => `${f.name}: ${f.per100g.kcal} kcal, but its protein, carbs and fat make ${Math.round(kcalOf(f.per100g))}`);
}

export function checkRecipes(recipes: FileRecipe[], foods: FoodInput[]): RecipeCheck[] {
  const byName = Object.fromEntries(foods.map((f) => [f.name, f]));
  return recipes.map((recipe) => {
    const seasonings = recipeSeasoningsSchema.parse(recipe.seasonings ?? null);
    const computed = computeRecipeNutrition(
      { ingredients: recipe.ingredients.map((i) => ({ foodId: i.foodName, rawGrams: i.rawGrams })), seasonings },
      byName,
    );
    const odd: string[] = [];
    const fatShare = (computed.fat * 9) / computed.kcal;
    if (fatShare > MAX_FAT_SHARE) odd.push(`${Math.round(fatShare * 100)}% of calories from fat`);
    if ((computed.protein / computed.kcal) * 100 < MIN_PROTEIN_PER_100_KCAL) odd.push(`only ${computed.protein} g protein in ${Math.round(computed.kcal)} kcal`);
    const used = recipe.ingredients.map((i) => byName[i.foodName]!);
    const roots = used.filter((f) => !f.jainSafe || isJainExcludedFood(f.name)).map((f) => f.name);
    return {
      name: recipe.name,
      computed,
      odd,
      unsure: seasonings === null ? ['masala is not recorded'] : seasonings.filter((s) => !s.sure).map((s) => s.id),
      notJain: [...(roots.length > 0 ? [roots.join(', ')] : []), ...(mixesCurdAndPulse(used) ? ['curd with dal, besan or soya'] : [])],
    };
  });
}

export async function readDataFile<T>(name: string): Promise<T> {
  return JSON.parse(await fs.readFile(new URL(`../../data/${name}.json`, import.meta.url), 'utf-8')) as T;
}

/** Our dishes and the home recipes with a source (made by `import-real-recipes -- --write`). */
export const readAllRecipes = async <T extends FileRecipe>(): Promise<T[]> => [...(await readDataFile<T[]>('recipes')), ...(await readDataFile<T[]>('realRecipes'))];

async function main(): Promise<void> {
  const foods = foodInputSchema.array().parse(await readDataFile('foods'));
  const checks = checkRecipes(await readAllRecipes(), foods);
  const list = (title: string, lines: string[]) => console.log(`\n${title}: ${lines.length}\n${lines.map((l) => `  ${l}`).join('\n')}`);
  const allergens = (c: RecipeCheck): Allergen[] => c.computed.allergens;
  list('Foods where calories and macros do not match', checkFoods(foods));
  list('Recipes with odd numbers', checks.filter((c) => c.odd.length > 0).map((c) => `${c.name}: ${c.odd.join(', ')}`));
  list('Masala to check (counted as an allergen until then)', checks.filter((c) => c.unsure.length > 0).map((c) => `${c.name}: ${c.unsure.join(', ')}`));
  list('Not Jain-safe only because of curd with dal, besan or soya', checks.filter((c) => c.notJain.length === 1 && c.notJain[0]!.startsWith('curd with')).map((c) => c.name));
  list('All allergens', checks.map((c) => `${c.name}: ${allergens(c).join(', ') || 'none'}`));
}

const isMainModule = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMainModule) {
  main().catch((error: unknown) => {
    console.error('Recipe check failed:', error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
