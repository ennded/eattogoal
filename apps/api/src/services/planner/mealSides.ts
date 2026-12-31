import { MEAL_SIDES, computeRecipeNutrition, mealSideSchema, type FoodNutritionSource, type MealSide } from '@eat2goal/shared';
import { computeCostPerServing } from '../../routes/admin/recipeComputation.js';

/** The foods the sides are made of. Load these with the foods of the recipes. */
export const MEAL_SIDE_FOOD_NAMES = [...new Set(Object.values(MEAL_SIDES).flatMap((side) => side.foods.map((f) => f.foodName)))];

/** Bhakri, poli, roti, rice, dal and curd, with numbers from the Food and GroceryItem tables. A side with a missing food is left out. */
export async function loadMealSides(foods: Array<FoodNutritionSource & { id: string }>): Promise<MealSide[]> {
  const byName = new Map(foods.map((f) => [f.name, f]));
  const sides = await Promise.all(
    mealSideSchema.options.map(async (id): Promise<MealSide | null> => {
      const { foods: made, ...side } = MEAL_SIDES[id];
      const used = made.flatMap(({ foodName, rawGrams }) => {
        const food = byName.get(foodName);
        return food ? [{ food, rawGrams }] : [];
      });
      if (used.length < made.length) return null;
      const ingredients = used.map(({ food, rawGrams }) => ({ foodId: food.id, rawGrams }));
      const { dietType, jainSafe, allergens, ...nutrition } = computeRecipeNutrition({ ingredients }, Object.fromEntries(used.map(({ food }) => [food.id, food])));
      return { id, ...side, ingredients, dietType, jainSafe, allergens, nutrition, costPerServing: await computeCostPerServing(ingredients) };
    }),
  );
  return sides.filter((side) => side !== null);
}
