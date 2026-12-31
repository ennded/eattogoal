import type { FoodLookup, PlannerRecipe } from './types.js';

/** From this many raw grams in a serving a fruit is eaten as fruit. Below it is a flavour, such as lemon juice. */
export const FRUIT_GRAMS = 30;

/** The fruit of a dish that is only a fruit (guava, a bowl of papaya). undefined: any other dish. */
export function plainFruitOf(recipe: Pick<PlannerRecipe, 'ingredients'>, foods: FoodLookup) {
  const [only, other] = recipe.ingredients;
  if (!only || other || only.rawGrams < FRUIT_GRAMS) return undefined;
  const food = foods[only.foodId];
  return food?.category === 'fruit' ? food : undefined;
}

/**
 * Fruit alone has few calories and little protein, so the planner never makes it the whole breakfast or snack. It goes next
 * to the planned dish (see `addFruit`). The user may still pin it or choose it by hand.
 */
export const isPlainFruit = (recipe: Pick<PlannerRecipe, 'ingredients'>, foods: FoodLookup): boolean => plainFruitOf(recipe, foods) !== undefined;
