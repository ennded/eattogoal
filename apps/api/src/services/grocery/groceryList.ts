import { Types } from 'mongoose';
import { buildGroceryList, mealNeeds, shownFoodName, totalNeeds, type FoodGrams, type GroceryList, type MealType, type ProteinSide, type ShopItem, type WeekDay } from '@eat2goal/shared';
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

const SLOTS: MealType[] = ['breakfast', 'lunch', 'snack', 'dinner'];
type MealRows = NonNullable<PlanGrocery['byMeal']>;

const toRow = ({ foodId, grams }: FoodGrams) => ({ foodId: new Types.ObjectId(foodId), rawGrams: grams });
const addUp = (rows: MealRows) => totalNeeds(rows.map((row) => row.needs.map((n) => ({ foodId: n.foodId.toString(), grams: n.rawGrams }))));

function rowsOf(day: WeekDay, slots: MealType[], { recipes, sides = [] }: GrocerySources, householdSize: number): MealRows {
  return slots
    .map((slot) => ({ date: new Date(`${day.date}T00:00:00Z`), slot, needs: mealNeeds(day.meals.filter((m) => m.slot === slot), { recipes, sides }, householdSize).map(toRow) }))
    .filter((row) => row.needs.length > 0);
}

/** The raw grams of each food for the whole household. Saved on approval, so later recipe or profile changes do not alter it. */
export function planGrocery(days: WeekDay[], context: GrocerySources, householdSize: number): PlanGrocery {
  const byMeal = days.flatMap((day) => rowsOf(day, SLOTS, context, householdSize));
  return {
    householdSize,
    byMeal,
    needs: addUp(byMeal).map(({ foodId, grams }) => {
      const food = context.foods[foodId];
      if (!food) throw new Error(`Food ${foodId} of an approved recipe does not exist`);
      return { foodId: new Types.ObjectId(foodId), name: food.displayName ?? food.name, rawGrams: grams };
    }),
  };
}

/**
 * The saved list after some meals of one day changed. Only the amounts of those meals are worked out again, for the
 * household the list was made for. All other amounts stay as they were approved.
 */
export function changeGrocery(grocery: PlanGrocery, day: WeekDay, slots: MealType[], sources: GrocerySources): PlanGrocery {
  const byMeal = [
    ...grocery.byMeal!.filter((row) => !(row.date.toISOString().startsWith(day.date) && slots.includes(row.slot))),
    ...rowsOf(day, slots, sources, grocery.householdSize),
  ].sort((a, b) => a.date.getTime() - b.date.getTime() || SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot));
  const names = new Map(grocery.needs.map((n) => [n.foodId.toString(), n.name]));
  return {
    ...grocery,
    byMeal,
    needs: addUp(byMeal).map(({ foodId, grams }) => {
      const food = sources.foods[foodId];
      const name = names.get(foodId) ?? food?.displayName ?? food?.name;
      if (!name) throw new Error(`Food ${foodId} of an approved recipe does not exist`);
      return { foodId: new Types.ObjectId(foodId), name, rawGrams: grams };
    }),
  };
}

/** The user's food at home and the shop items for these foods, as they are now. */
export async function loadShop(userId: string, foodIds: (string | Types.ObjectId)[]): Promise<{ pantry: FoodGrams[]; items: ShopItem[] }> {
  const [pantry, items] = await Promise.all([PantryModel.findOne({ userId }).lean(), GroceryItemModel.find({ foodIds: { $in: foodIds } }).lean()]);
  return {
    pantry: (pantry?.items ?? []).map((i) => ({ foodId: i.foodId.toString(), grams: i.grams })),
    items: items.map((item) => ({
      id: item._id.toString(),
      name: item.name,
      foodIds: item.foodIds.map((id) => id.toString()),
      packSizes: item.packSizes.map(({ label, grams }) => ({ label, grams })),
      shelfLifeDays: item.shelfLifeDays,
      pricePer100g: item.pricePer100g,
      priceSource: item.priceSource,
    })),
  };
}

/** Saved needs minus the user's pantry as it is now, in packs and prices as they are now. */
export async function loadGroceryList(userId: string, grocery: Pick<PlanGrocery, 'needs'>): Promise<GroceryList> {
  const [{ pantry, items }, foods] = await Promise.all([
    loadShop(userId, grocery.needs.map((n) => n.foodId)),
    FoodModel.find({ _id: { $in: grocery.needs.map((n) => n.foodId) } }, { name: 1, displayName: 1, certifiedGlutenFree: 1 }).lean(),
  ]);
  // The name as it is now: an older plan was saved with the older name.
  const shown = new Map(foods.map((f) => [f._id.toString(), shownFoodName(f)]));
  return buildGroceryList(
    grocery.needs.map((n) => ({ foodId: n.foodId.toString(), name: shown.get(n.foodId.toString()) ?? n.name, grams: n.rawGrams })),
    pantry,
    items,
  );
}
