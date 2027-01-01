import { Types } from 'mongoose';
import { buildGroceryList, mealNeeds, shownFoodName, totalNeeds, withPriceCheck, type FoodGrams, type GroceryList, type MealSide, type MealType, type PriceCheck, type ProteinSide, type ShopItem, type WeekDay } from '@eat2goal/shared';
import { FoodModel } from '../../models/Food.js';
import { GroceryItemModel } from '../../models/GroceryItem.js';
import type { PlanGrocery } from '../../models/MealPlan.js';
import { PantryModel } from '../../models/Pantry.js';
import { dayText, indiaToday, mealIsOver } from '../planner/planDates.js';

/** What the dishes are made of. */
export interface GrocerySources {
  recipes: { id: string; ingredients: { foodId: string; rawGrams: number }[]; plain?: { ingredients: { foodId: string; rawGrams: number }[] } }[];
  sides?: ProteinSide[];
  /** Bhakri, rice, dal and so on that go with a dish. */
  mealSides?: MealSide[];
  foods: Record<string, { name: string; displayName?: string; ediblePart?: number }>;
}

const SLOTS: MealType[] = ['breakfast', 'lunch', 'snack', 'dinner'];
type MealRows = NonNullable<PlanGrocery['byMeal']>;

const toRow = ({ foodId, grams }: FoodGrams) => ({ foodId: new Types.ObjectId(foodId), rawGrams: grams });
const addUp = (rows: MealRows) => totalNeeds(rows.map((row) => row.needs.map((n) => ({ foodId: n.foodId.toString(), grams: n.rawGrams }))));

function rowsOf(day: WeekDay, slots: MealType[], { recipes, sides = [], mealSides, foods }: GrocerySources, householdSize: number): MealRows {
  return slots
    .map((slot) => ({ date: new Date(`${day.date}T00:00:00Z`), slot, needs: mealNeeds(day.meals.filter((m) => m.slot === slot), { recipes, sides, mealSides, foods }, householdSize).map(toRow) }))
    .filter((row) => row.needs.length > 0);
}

/** The raw grams of each food for the whole household, as bought: fruit with its peel. Saved on approval, so later recipe or profile changes do not alter it. */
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

/**
 * The part of an approved plan's list that is not counted yet: after the user confirmed the food at home, only the meals from
 * then on. A plan that was approved later was made with those amounts, so all of it counts.
 */
export function uncountedPart(grocery: PlanGrocery, approvedAt: Date | undefined, countedAt: Date | undefined): { grocery: PlanGrocery; counted: boolean } {
  if (!grocery.byMeal?.length || !approvedAt || !countedAt || countedAt <= approvedAt) return { grocery, counted: false };
  const names = new Map(grocery.needs.map((n) => [n.foodId.toString(), n.name]));
  const byMeal = grocery.byMeal.filter((row) => !mealIsOver(row.date, row.slot, countedAt));
  return {
    counted: true,
    grocery: { ...grocery, byMeal, needs: addUp(byMeal).map((n) => ({ ...toRow(n), name: names.get(n.foodId)! })) },
  };
}

/** The needs of the meals that are over. */
export const usedNeeds = (byMeal: MealRows, now: Date): FoodGrams[] => addUp(byMeal.filter((row) => mealIsOver(row.date, row.slot, now)));

/** The user's food at home and the shop items for these foods, as they are now. */
export async function loadShop(userId: string, foodIds: (string | Types.ObjectId)[]): Promise<{ pantry: FoodGrams[]; countedAt?: Date; items: ShopItem[] }> {
  const [pantry, items] = await Promise.all([PantryModel.findOne({ userId }).lean(), GroceryItemModel.find({ foodIds: { $in: foodIds } }).lean()]);
  return {
    ...(pantry?.countedAt ? { countedAt: pantry.countedAt } : {}),
    pantry: (pantry?.items ?? []).map((i) => ({ foodId: i.foodId.toString(), grams: i.grams })),
    items: items.map((item) => ({
      id: item._id.toString(),
      name: item.name,
      foodIds: item.foodIds.map((id) => id.toString()),
      packSizes: item.packSizes.map(({ label, grams, priceInr }) => ({ label, grams, ...(priceInr ? { priceInr } : {}) })),
      shelfLifeDays: item.shelfLifeDays,
      pricePer100g: item.pricePer100g,
      priceSource: item.priceSource,
      ...(item.priceCheckedAt ? { priceCheckedOn: dayText(indiaToday(item.priceCheckedAt)) } : {}),
    })),
  };
}

/**
 * Saved needs minus the user's pantry as it is now, in packs and prices as they are now. `approvedAt`: of an approved plan.
 * `mealsLeftOnly`: the food at home was checked after that, so the list has only the meals from then on.
 */
export async function loadGroceryList(userId: string, saved: PlanGrocery, now: Date, approvedAt?: Date): Promise<GroceryList & { prices: PriceCheck; mealsLeftOnly?: true }> {
  const [{ pantry, items, countedAt }, foods] = await Promise.all([
    loadShop(userId, saved.needs.map((n) => n.foodId)),
    FoodModel.find({ _id: { $in: saved.needs.map((n) => n.foodId) } }, { name: 1, displayName: 1, certifiedGlutenFree: 1, category: 1 }).lean(),
  ]);
  // The name as it is now: an older plan was saved with the older name.
  const shown = new Map(foods.map((f) => [f._id.toString(), shownFoodName(f)]));
  const { grocery, counted } = uncountedPart(saved, approvedAt, countedAt);
  const built = buildGroceryList(
    grocery.needs.map((n) => ({ foodId: n.foodId.toString(), name: shown.get(n.foodId.toString()) ?? n.name, grams: n.rawGrams })),
    pantry,
    items,
  );
  const list = withPriceCheck(built, new Map(foods.map((f) => [f._id.toString(), f.category])), dayText(indiaToday(now)));
  return counted ? { ...list, mealsLeftOnly: true } : list;
}
