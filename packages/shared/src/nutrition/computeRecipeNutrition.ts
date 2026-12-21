import { DIET_TYPE_RANK, type Allergen, type DietType } from '../schemas/enums.js';
import type { Per100g } from '../schemas/food.js';
import { isJainExcludedFood } from './jainGuard.js';

const DIET_TYPE_BY_RANK: DietType[] = ['vegan', 'veg', 'egg', 'nonveg'];

export interface RecipeIngredientInput {
  foodId: string;
  rawGrams: number;
}

export interface FoodNutritionSource {
  /** The food name. Used by the Jain guard: onion, garlic, root vegetables, mushroom and honey are never Jain-safe. */
  name: string;
  per100g: Per100g;
  dietType: DietType;
  jainSafe: boolean;
  allergens: Allergen[];
}

export interface ComputedRecipeNutrition {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fibre: number;
  dietType: DietType;
  jainSafe: boolean;
  allergens: Allergen[];
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Sums per-serving nutrition from raw-gram ingredients, and merges each
 * ingredient's diet type to the least restrictive one actually present
 * (e.g. one non-veg ingredient makes the whole recipe non-veg).
 */
export function computeRecipeNutrition(
  recipe: { ingredients: RecipeIngredientInput[] },
  foodsById: Record<string, FoodNutritionSource>,
): ComputedRecipeNutrition {
  let kcal = 0;
  let protein = 0;
  let carbs = 0;
  let fat = 0;
  let fibre = 0;
  let dietRank = DIET_TYPE_RANK.vegan;
  let jainSafe = true;
  const allergens = new Set<Allergen>();

  for (const ingredient of recipe.ingredients) {
    const food = foodsById[ingredient.foodId];
    if (!food) {
      throw new Error(`computeRecipeNutrition: unknown foodId "${ingredient.foodId}"`);
    }

    const factor = ingredient.rawGrams / 100;
    kcal += food.per100g.kcal * factor;
    protein += food.per100g.protein * factor;
    carbs += food.per100g.carbs * factor;
    fat += food.per100g.fat * factor;
    fibre += food.per100g.fibre * factor;

    dietRank = Math.max(dietRank, DIET_TYPE_RANK[food.dietType]);
    // Both must be true: the hand-set flag AND the name guard (so a wrong flag cannot make onion Jain-safe).
    jainSafe = jainSafe && food.jainSafe && !isJainExcludedFood(food.name);
    for (const allergen of food.allergens) {
      allergens.add(allergen);
    }
  }

  return {
    kcal: Math.round(kcal),
    protein: round1(protein),
    carbs: round1(carbs),
    fat: round1(fat),
    fibre: round1(fibre),
    /* v8 ignore next -- DIET_TYPE_BY_RANK always has an entry for valid dietRank values */
    dietType: DIET_TYPE_BY_RANK[dietRank] ?? 'vegan',
    jainSafe,
    allergens: Array.from(allergens).sort(),
  };
}
