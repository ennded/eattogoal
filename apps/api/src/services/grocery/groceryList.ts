import { Types } from 'mongoose';
import { buildGroceryList, sumNeeds, type GroceryList, type PlanContext, type WeekDay } from '@eat2goal/shared';
import { GroceryItemModel } from '../../models/GroceryItem.js';
import type { PlanGrocery } from '../../models/MealPlan.js';
import { PantryModel } from '../../models/Pantry.js';

/** The raw grams of each food for the whole household. Saved on approval, so later recipe or profile changes do not alter it. */
export function planGrocery(days: WeekDay[], context: PlanContext): PlanGrocery {
  const { householdSize } = context.profile;
  const needs = sumNeeds(days, { recipes: context.recipes, sides: context.sides ?? [] }, householdSize);
  return {
    householdSize,
    needs: needs.map(({ foodId, grams }) => {
      const food = context.foods[foodId];
      if (!food) throw new Error(`Food ${foodId} of an approved recipe does not exist`);
      return { foodId: new Types.ObjectId(foodId), name: food.name, rawGrams: grams };
    }),
  };
}

/** Saved needs minus the user's pantry as it is now, in packs and prices as they are now. */
export async function loadGroceryList(userId: string, grocery: PlanGrocery): Promise<GroceryList> {
  const [pantry, items] = await Promise.all([
    PantryModel.findOne({ userId }).lean(),
    GroceryItemModel.find({ foodIds: { $in: grocery.needs.map((n) => n.foodId) } }).lean(),
  ]);
  return buildGroceryList(
    grocery.needs.map((n) => ({ foodId: n.foodId.toString(), name: n.name, grams: n.rawGrams })),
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
