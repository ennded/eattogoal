import { Types } from 'mongoose';
import { buildGroceryList, shownFoodName, sumNeeds, type GroceryList, type ProteinSide, type WeekDay } from '@eat2goal/shared';
import { FoodModel } from '../../models/Food.js';
import { GroceryItemModel } from '../../models/GroceryItem.js';
import type { PlanGrocery } from '../../models/MealPlan.js';
import { PantryModel } from '../../models/Pantry.js';

/** What the dishes are made of. */
export interface GrocerySources {
  recipes: { id: string; ingredients: { foodId: string; rawGrams: number }[] }[];
  sides?: ProteinSide[];
  foods: Record<string, { name: string; displayName?: string }>;
}

/** The raw grams of each food for the whole household. Saved on approval, so later recipe or profile changes do not alter it. */
export function planGrocery(days: WeekDay[], context: GrocerySources, householdSize: number): PlanGrocery {
  const needs = sumNeeds(days, { recipes: context.recipes, sides: context.sides ?? [] }, householdSize);
  return {
    householdSize,
    needs: needs.map(({ foodId, grams }) => {
      const food = context.foods[foodId];
      if (!food) throw new Error(`Food ${foodId} of an approved recipe does not exist`);
      return { foodId: new Types.ObjectId(foodId), name: food.displayName ?? food.name, rawGrams: grams };
    }),
  };
}

/** Saved needs minus the user's pantry as it is now, in packs and prices as they are now. */
export async function loadGroceryList(userId: string, grocery: PlanGrocery): Promise<GroceryList> {
  const [pantry, items, foods] = await Promise.all([
    PantryModel.findOne({ userId }).lean(),
    GroceryItemModel.find({ foodIds: { $in: grocery.needs.map((n) => n.foodId) } }).lean(),
    FoodModel.find({ _id: { $in: grocery.needs.map((n) => n.foodId) } }, { name: 1, displayName: 1, certifiedGlutenFree: 1 }).lean(),
  ]);
  // The name as it is now: an older plan was saved with the older name.
  const shown = new Map(foods.map((f) => [f._id.toString(), shownFoodName(f)]));
  return buildGroceryList(
    grocery.needs.map((n) => ({ foodId: n.foodId.toString(), name: shown.get(n.foodId.toString()) ?? n.name, grams: n.rawGrams })),
    (pantry?.items ?? []).map((i) => ({ foodId: i.foodId.toString(), grams: i.grams })),
    items.map((item) => ({
      id: item._id.toString(),
      name: item.name,
      foodIds: item.foodIds.map((id) => id.toString()),
      packSizes: item.packSizes.map(({ label, grams }) => ({ label, grams })),
      shelfLifeDays: item.shelfLifeDays,
      pricePer100g: item.pricePer100g,
      priceSource: item.priceSource,
    })),
  );
}
