import type { RecipeIngredient, RecipeSeasonings } from '@eat2goal/shared';
import { computeRecipeNutrition, gramsToBuy, masalaToSeasonings, type FoodNutritionSource } from '@eat2goal/shared';
import { ApiError } from '../../middleware/errorHandler.js';
import { FoodModel, type FoodDocument } from '../../models/Food.js';
import { GroceryItemModel } from '../../models/GroceryItem.js';
import { OwnDishModel } from '../../models/OwnDish.js';
import { PortionMeasureModel } from '../../models/PortionMeasure.js';
import type { Types } from 'mongoose';
import { RecipeModel, type RecipeDocument } from '../../models/Recipe.js';

/** The parts of a saved food that nutrition, diet and allergens are computed from. */
export const toFoodSource = (doc: Pick<FoodDocument, 'name' | 'category' | 'per100g' | 'dietType' | 'jainSafe' | 'allergens' | 'certifiedGlutenFree'>): FoodNutritionSource => ({
  name: doc.name,
  category: doc.category,
  per100g: doc.per100g,
  dietType: doc.dietType,
  jainSafe: doc.jainSafe,
  allergens: doc.allergens,
  certifiedGlutenFree: doc.certifiedGlutenFree,
});

/** Masala as plain data. null: not recorded. */
export const plainSeasonings = (seasonings: RecipeSeasonings | undefined): RecipeSeasonings => seasonings?.map(({ id, sure }) => ({ id, sure })) ?? null;

/**
 * Looks up a GroceryItem that lists each ingredient's food, so a recipe's cost can be
 * estimated even though recipes only reference raw Foods, not purchasable GroceryItems.
 * The price is for the food as it is bought, with peel (see `ediblePart`).
 * An ingredient with no matching grocery item contributes 0 to the cost.
 */
export async function computeCostPerServing(ingredients: RecipeIngredient[]): Promise<number> {
  const foodIds = ingredients.map((ingredient) => ingredient.foodId);
  const [groceryItems, peeled] = await Promise.all([
    GroceryItemModel.find({ foodIds: { $in: foodIds } }),
    FoodModel.find({ _id: { $in: foodIds }, ediblePart: { $exists: true } }).select('ediblePart').lean(),
  ]);
  const foodById = new Map(peeled.map((food) => [food._id.toString(), food]));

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
      cost += (gramsToBuy(ingredient.rawGrams, foodById.get(ingredient.foodId)) / 100) * pricePer100g;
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
  seasonings: RecipeSeasonings,
): Promise<RecipeDocument['computed']> {
  const portionMeasure = await PortionMeasureModel.findOne({ _id: { $eq: portionMeasureId } });
  const computed = await computeDish(ingredients, seasonings);
  if (!portionMeasure) {
    throw new ApiError(
      400,
      'UNKNOWN_PORTION_MEASURE',
      `Unknown portion measure id "${portionMeasureId}"`,
    );
  }
  return computed;
}

/** Nutrition, diet, allergens and cost of one serving: the same for a recipe and for a user's own dish. */
async function computeDish(ingredients: RecipeIngredient[], seasonings: RecipeSeasonings): Promise<RecipeDocument['computed']> {
  const foodDocs = await FoodModel.find({
    _id: { $in: ingredients.map((ingredient) => ingredient.foodId) },
  });
  const foodsById: Record<string, FoodNutritionSource> = {};
  for (const doc of foodDocs) {
    foodsById[doc._id.toString()] = toFoodSource(doc);
  }

  const missingFoodId = ingredients.find((ingredient) => !foodsById[ingredient.foodId]);
  if (missingFoodId) {
    throw new ApiError(400, 'UNKNOWN_FOOD', `Unknown foodId "${missingFoodId.foodId}"`);
  }

  const nutrition = computeRecipeNutrition({ ingredients, seasonings }, foodsById);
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

/**
 * Computes nutrition, diet, allergens and cost again for every recipe that uses this food.
 * A recipe that points to a deleted food or measure cannot be computed: it is left as it was and returned in `skipped`.
 */
export async function recomputeRecipesUsingFood(foodId: Types.ObjectId): Promise<{ updated: number; skipped: string[] }> {
  const recipes = await RecipeModel.find({ 'ingredients.foodId': foodId }).lean();
  const skipped: string[] = [];
  for (const recipe of recipes) {
    try {
      const computed = await computeRecipeComputedFields(
        recipe.ingredients.map((i) => ({ foodId: i.foodId.toString(), rawGrams: i.rawGrams })),
        recipe.servingMeasure.portionMeasureId.toString(),
        plainSeasonings(recipe.seasonings),
      );
      await RecipeModel.updateOne({ _id: recipe._id }, { $set: { computed } });
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      skipped.push(recipe._id.toString());
    }
  }
  // The users' own dishes too. A saved plan keeps the numbers it was made with, as for a recipe.
  const own = await OwnDishModel.find({ 'ingredients.foodId': foodId }).select('ingredients masala').lean();
  for (const dish of own) {
    try {
      const computed = await computeDish(
        dish.ingredients.map((i) => ({ foodId: i.foodId.toString(), rawGrams: i.rawGrams })),
        masalaToSeasonings(dish.masala),
      );
      await OwnDishModel.updateOne({ _id: dish._id }, { $set: { computed } });
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      skipped.push(dish._id.toString());
    }
  }
  return { updated: recipes.length + own.length - skipped.length, skipped };
}

/** Computes costPerServing again for every recipe and own dish that uses one of these foods. Nothing else in the recipe changes. */
export async function recomputeRecipeCosts(foodIds: Types.ObjectId[]): Promise<void> {
  const recipes = await RecipeModel.find({ 'ingredients.foodId': { $in: foodIds } }).select('ingredients').lean();
  for (const recipe of recipes) {
    const costPerServing = await computeCostPerServing(
      recipe.ingredients.map((i) => ({ foodId: i.foodId.toString(), rawGrams: i.rawGrams })),
    );
    await RecipeModel.updateOne({ _id: recipe._id }, { $set: { 'computed.costPerServing': costPerServing } });
  }
  for (const dish of await OwnDishModel.find({ 'ingredients.foodId': { $in: foodIds } }).select('ingredients').lean()) {
    const costPerServing = await computeCostPerServing(dish.ingredients.map((i) => ({ foodId: i.foodId.toString(), rawGrams: i.rawGrams })));
    await OwnDishModel.updateOne({ _id: dish._id }, { $set: { 'computed.costPerServing': costPerServing } });
  }
}
