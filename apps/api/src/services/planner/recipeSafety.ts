import {
  adaptForAllergies,
  computeRecipeNutrition,
  foodAllergens,
  seasoningAllergens,
  type Allergen,
  type FoodNutritionSource,
  type LeaveOutId,
  type RecipeSeasonings,
} from '@eat2goal/shared';

interface SafetyInput {
  ingredients: { foodId: string; rawGrams: number }[];
  /** As saved on the recipe. May be older than a safety rule. */
  allergens: Allergen[];
  jainSafe: boolean;
  seasonings: RecipeSeasonings;
  steps: string[];
}

/**
 * Works out the allergens and the Jain flag again from the foods, the masala and the cooking steps as they are now. The
 * strictest answer wins: this can only add an allergen or remove Jain-safe.
 *
 * The one exception is for this user's allergies: when hing or whole mustard seeds are the ONLY source, the dish is made
 * without them. Then `leaveOut` names them, `allergens` no longer has theirs, and `steps` are changed to match.
 */
export function withCurrentSafety<T extends SafetyInput>(
  recipe: T,
  foodsById: Record<string, FoodNutritionSource>,
  allergies: readonly Allergen[] = [],
): Omit<T, 'seasonings'> & { leaveOut?: LeaveOutId[] } {
  const { seasonings, ...rest } = recipe;
  const hidden = seasoningAllergens(seasonings);
  const known = recipe.ingredients.every((i) => foodsById[i.foodId]);
  const fromFoods = recipe.ingredients.flatMap((i) => (foodsById[i.foodId] ? foodAllergens(foodsById[i.foodId]!) : []));
  // Saved, but we cannot see where it comes from: it cannot be left out either.
  const unexplained = recipe.allergens.filter((a) => ![...fromFoods, ...hidden.contains, ...hidden.mayContain].includes(a));
  const mayAdapt = known && !unexplained.some((a) => allergies.includes(a));
  const dish = adaptForAllergies({ foodAllergens: fromFoods, seasonings, steps: recipe.steps }, mayAdapt ? allergies : []);
  const adapted = dish.leaveOut.length > 0;
  return {
    ...rest,
    allergens: [...new Set([...(adapted ? unexplained : recipe.allergens), ...dish.allergens])].sort(),
    jainSafe: recipe.jainSafe && known && computeRecipeNutrition({ ingredients: recipe.ingredients, seasonings }, foodsById).jainSafe,
    steps: dish.steps,
    ...(adapted ? { leaveOut: dish.leaveOut } : {}),
  };
}
