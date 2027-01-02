import {
  amountToGrams,
  computeRecipeNutrition,
  dishFit,
  homeMeasuresOf,
  masalaToSeasonings,
  seasoningAllergens,
  shownFoodName,
  type Allergen,
  type Masala,
  type OwnDishItem,
  type OwnDishNumbers,
  type UserDietType,
} from '@eat2goal/shared';
import { ApiError } from '../../middleware/errorHandler.js';
import { FoodModel, type FoodDocument } from '../../models/Food.js';
import { GroceryItemModel } from '../../models/GroceryItem.js';
import { computeCostPerServing, toFoodSource } from '../../routes/admin/recipeComputation.js';
import { readProfile } from '../profile/profileStore.js';
import { avoidedFoodIds } from './ownDishStore.js';

type LoadedFood = FoodDocument & { _id: { toString(): string } };

export async function loadFoods(foodIds: readonly string[]): Promise<Map<string, LoadedFood>> {
  const foods = await FoodModel.find({ _id: { $in: foodIds } }).lean();
  return new Map(foods.map((food) => [food._id.toString(), food]));
}

/** Raw grams for one serving, each food once. Refuses a food we do not have, and a measure without a sourced weight. */
export function toIngredients(items: readonly OwnDishItem[], servings: number, foods: ReadonlyMap<string, LoadedFood>): { foodId: string; rawGrams: number }[] {
  const grams = new Map<string, number>();
  for (const { foodId: typed, amount, unit } of items) {
    const foodId = typed.toLowerCase();
    const food = foods.get(foodId);
    if (!food) throw new ApiError(400, 'UNKNOWN_FOOD', 'One of these foods is not on our list.');
    const all = amountToGrams(amount, unit, food.name);
    if (all === null) throw new ApiError(400, 'NO_WEIGHT', `We have no checked weight for this measure of ${shownFoodName(food)}. Use grams.`);
    grams.set(foodId, (grams.get(foodId) ?? 0) + all / servings);
  }
  return [...grams].map(([foodId, rawGrams]) => ({ foodId, rawGrams: Math.round(rawGrams * 100) / 100 }));
}

/** Everything about one serving, for this user. The stored numbers of a saved dish are made by this too. */
export async function ownDishNumbers(
  userId: string,
  ingredients: readonly { foodId: string; rawGrams: number }[],
  masala: Masala,
  foods: ReadonlyMap<string, LoadedFood>,
): Promise<OwnDishNumbers> {
  const seasonings = masalaToSeasonings(masala);
  const known = ingredients.filter((i) => foods.has(i.foodId));
  const sources = Object.fromEntries(known.map((i) => [i.foodId, toFoodSource(foods.get(i.foodId)!)]));
  const { dietType, jainSafe, allergens, ...nutrition } = computeRecipeNutrition({ ingredients: [...known], seasonings }, sources);
  const used = known.map((i) => foods.get(i.foodId)!);
  const [costPerServing, priced, profile] = await Promise.all([
    computeCostPerServing([...known]),
    GroceryItemModel.find({ foodIds: { $in: known.map((i) => i.foodId) } }).select('foodIds').lean(),
    readProfile(userId, ['allergens', 'dietType', 'avoidFoodIds', 'dislikes']),
  ]);
  const withPrice = new Set(priced.flatMap((item) => item.foodIds.map(String)));
  const mayContain = seasoningAllergens(seasonings).mayContain;
  const certain = new Set(computeRecipeNutrition({ ingredients: [...known], seasonings: seasonings.filter((s) => s.sure) }, sources).allergens);
  return {
    nutrition,
    costPerServing,
    unpriced: known.filter((i) => !withPrice.has(i.foodId)).map((i) => shownFoodName(foods.get(i.foodId)!)),
    dietType,
    jainSafe,
    allergens: allergens.filter((a) => certain.has(a)),
    mayContain: mayContain.filter((a) => !certain.has(a)),
    fit: dishFit(
      { foods: known.map((i) => ({ id: i.foodId, shownName: shownFoodName(foods.get(i.foodId)!), ...sources[i.foodId]! })), seasonings, dietType, jainSafe },
      {
        allergens: [...(profile?.allergens ?? [])] as Allergen[],
        dietType: profile?.dietType as UserDietType | undefined,
        avoidFoodIds: avoidedFoodIds(profile ?? {}, used),
      },
    ),
  };
}

export const toOwnDishFood = (food: LoadedFood) => ({ foodId: food._id.toString(), name: shownFoodName(food), measures: homeMeasuresOf(food.name) });
