import type { RecipeIngredient } from '@eat2goal/shared';
import { computeRecipeNutrition, type FoodNutritionSource } from '@eat2goal/shared';
import { ApiError } from '../../middleware/errorHandler.js';
import { FoodModel } from '../../models/Food.js';
import { GroceryItemModel } from '../../models/GroceryItem.js';
import { PortionMeasureModel } from '../../models/PortionMeasure.js';
import type { RecipeDocument } from '../../models/Recipe.js';

/**
 * Looks up a GroceryItem that lists each ingredient's food, so a recipe's cost can be
 * estimated even though recipes only reference raw Foods, not purchasable GroceryItems.
 * An ingredient with no matching grocery item contributes 0 to the cost.
 */
export async function computeCostPerServing(ingredients: RecipeIngredient[]): Promise<number> {
  const foodIds = ingredients.map((ingredient) => ingredient.foodId);
  const groceryItems = await GroceryItemModel.find({ foodIds: { $in: foodIds } });

  const pricePer100gByFoodId = new Map<string, number>();
  for (const item of groceryItems) {
    for (const foodId of item.foodIds) {
      if (!pricePer100gByFoodId.has(foodId.toString())) {
        pricePer100gByFoodId.set(foodId.toString(), item.pricePer100g);
      }
    }
  }

  let cost = 0;
  for (const ingredient of ingredients) {
    const pricePer100g = pricePer100gByFoodId.get(ingredient.foodId);
    if (pricePer100g !== undefined) {
      cost += (ingredient.rawGrams / 100) * pricePer100g;
    }
  }

  return Math.round(cost * 100) / 100;
}

/**
 * Validates that every referenced food and the serving's portion measure exist, then
 * computes nutrition and cost. Throws a 400 ApiError (not a 500) for a bad reference,
 * since that is a client mistake, not a server fault.
 */
export async function computeRecipeComputedFields(
  ingredients: RecipeIngredient[],
  portionMeasureId: string,
): Promise<RecipeDocument['computed']> {
  const foodDocs = await FoodModel.find({
    _id: { $in: ingredients.map((ingredient) => ingredient.foodId) },
  });
  const foodsById: Record<string, FoodNutritionSource> = {};
  for (const doc of foodDocs) {
    foodsById[doc._id.toString()] = {
      name: doc.name,
      per100g: doc.per100g,
      dietType: doc.dietType,
      jainSafe: doc.jainSafe,
      allergens: doc.allergens,
    };
  }

  const missingFoodId = ingredients.find((ingredient) => !foodsById[ingredient.foodId]);
  if (missingFoodId) {
    throw new ApiError(400, 'UNKNOWN_FOOD', `Unknown foodId "${missingFoodId.foodId}"`);
  }

  const portionMeasure = await PortionMeasureModel.findById(portionMeasureId);
  if (!portionMeasure) {
    throw new ApiError(
      400,
      'UNKNOWN_PORTION_MEASURE',
      `Unknown portion measure id "${portionMeasureId}"`,
    );
  }

  const nutrition = computeRecipeNutrition({ ingredients }, foodsById);
  const costPerServing = await computeCostPerServing(ingredients);

  return {
    nutrition: {
      kcal: nutrition.kcal,
      protein: nutrition.protein,
      carbs: nutrition.carbs,
      fat: nutrition.fat,
      fibre: nutrition.fibre,
    },
    dietType: nutrition.dietType,
    jainSafe: nutrition.jainSafe,
    allergens: nutrition.allergens,
    costPerServing,
  };
}
