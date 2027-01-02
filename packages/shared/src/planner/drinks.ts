import type { MealType } from '../schemas/enums.js';
import type { FoodLookup, PlannerRecipe } from './types.js';

// Rules for drinks. Juice has the sugar of the fruit and hardly any fibre, so it is small, rare and never our own idea.

/** One glass: 1 cup of orange or apple juice in USDA FoodData Central (FDC 169098 and 173933). */
export const JUICE_GLASS_GRAMS = 248;
/** Fruit juices in the Food table -> the whole fruit to suggest in place of it. */
export const WHOLE_FRUIT_OF_JUICE: Readonly<Record<string, string>> = { 'Orange Juice': 'Orange', 'Apple Juice': 'Apple' };
/** Juice, smoothies, lassi and chaas go with these meals only. */
export const DRINK_SLOTS: readonly MealType[] = ['breakfast', 'snack'];
/** On a recipe of ours that is a drink. */
export const DRINK_TAG = 'drink';
/** An own dish of the user has no tags, so its name counts. */
const DRINK_NAME = /\b(juice|smoothie|lassi|chaas|chaach|mattha|milk ?shake)\b/i;

type Dish = Pick<PlannerRecipe, 'ingredients'>;

/** The whole fruit of a juice in this dish. undefined: no juice in it. */
export function wholeFruitFor(dish: Dish, foods: FoodLookup): string | undefined {
  for (const { foodId, rawGrams } of dish.ingredients) {
    const name = foods[foodId]?.name;
    if (rawGrams > 0 && name !== undefined && Object.hasOwn(WHOLE_FRUIT_OF_JUICE, name)) return WHOLE_FRUIT_OF_JUICE[name];
  }
  return undefined;
}

/** Grams of fruit juice in one serving. */
export const juiceGrams = (dish: Dish, foods: FoodLookup): number =>
  dish.ingredients.reduce((sum, i) => sum + (Object.hasOwn(WHOLE_FRUIT_OF_JUICE, foods[i.foodId]?.name ?? '') ? i.rawGrams : 0), 0);

export const isDrink = (dish: Pick<PlannerRecipe, 'ingredients' | 'name' | 'tags'>, foods: FoodLookup): boolean =>
  dish.tags.includes(DRINK_TAG) || DRINK_NAME.test(dish.name) || juiceGrams(dish, foods) > 0;
