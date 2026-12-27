import type { MealType } from '../schemas/enums.js';
import { proteinSourceOfFood } from './proteinSource.js';
import type { FoodLookup, PlannerRecipe } from './types.js';

/**
 * How much soya and tofu a plan may have. This is the ONE place to change it (for a dietitian).
 * Breakfast, lunch and dinner are main meals.
 */
export const SOYA_LIMITS = {
  /** Main meals with soya or tofu in one day. */
  maxMainMealsPerDay: 1,
  /** Snacks with soya or tofu in one day (0 or 1, because a day has one snack). */
  maxSnacksPerDay: 1,
  /** A soya snack is small: at most this many grams of protein may come from soya or tofu, in the portion on the plan. */
  maxSnackSoyaProteinG: 10,
  /** Days in a week with any soya or tofu. */
  maxDaysPerWeek: 5,
};
export type SoyaLimits = typeof SOYA_LIMITS;

/** Any soya or tofu in the dish. It uses the allergen list, so soya hidden in a masala would count too. */
export const hasSoya = (recipe: Pick<PlannerRecipe, 'allergens'>): boolean => recipe.allergens.includes('soy');

/** Grams of protein from soya and tofu in one serving. */
export function soyaProtein(recipe: PlannerRecipe, foods: FoodLookup): number {
  return recipe.ingredients.reduce((sum, i) => {
    const food = foods[i.foodId];
    return food && proteinSourceOfFood(food.name) === 'soya' ? sum + (i.rawGrams * food.proteinPer100g) / 100 : sum;
  }, 0);
}

/** False for a soya snack that is too big in this portion. Main meals have no size limit. */
export function soyaPortionFits(recipe: PlannerRecipe, slot: MealType, portion: number, foods: FoodLookup): boolean {
  return slot !== 'snack' || !hasSoya(recipe) || soyaProtein(recipe, foods) * portion <= SOYA_LIMITS.maxSnackSoyaProteinG + 1e-6;
}

interface SoyaDay {
  date: string;
  meals: Array<{ slot: MealType; kind: string; recipeId: string | null; portion: number }>;
}

/** Every place where a week breaks the soya limits, in plain words. Empty: the week is fine. */
export function soyaProblems(days: readonly SoyaDay[], recipes: readonly PlannerRecipe[], foods: FoodLookup): string[] {
  const byId = new Map(recipes.map((r) => [r.id, r]));
  const problems: string[] = [];
  let soyaDays = 0;
  for (const day of days) {
    const soya = day.meals.flatMap((meal) => {
      const recipe = meal.kind === 'recipe' ? byId.get(meal.recipeId!) : undefined;
      return recipe && hasSoya(recipe) ? [{ ...meal, recipe }] : [];
    });
    if (soya.length > 0) soyaDays += 1;
    const snacks = soya.filter((meal) => meal.slot === 'snack');
    if (soya.length - snacks.length > SOYA_LIMITS.maxMainMealsPerDay) problems.push(`${day.date}: ${soya.length - snacks.length} main meals with soya`);
    if (snacks.length > SOYA_LIMITS.maxSnacksPerDay) problems.push(`${day.date}: ${snacks.length} snacks with soya`);
    if (snacks.some((meal) => !soyaPortionFits(meal.recipe, meal.slot, meal.portion, foods))) problems.push(`${day.date}: the soya snack is too big`);
  }
  if (soyaDays > SOYA_LIMITS.maxDaysPerWeek) problems.push(`soya on ${soyaDays} days`);
  return problems;
}
