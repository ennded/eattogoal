import type { FoodCategory } from '../schemas/enums.js';
import type { FoodGrams, GroceryLine } from './groceryList.js';

/** Food that keeps this many days or fewer is fresh: it is not carried over to the next week. */
export const FRESH_SHELF_LIFE_DAYS = 7;

/** Milk, curd, paneer, meat and fish are always fresh, also when no shop item tells how long they keep. */
const FRESH_CATEGORIES: ReadonlySet<FoodCategory> = new Set<FoodCategory>(['dairy', 'meat']);

/** Does this food spoil quickly? `shelfLifeDays` null: no shop sells it yet. */
export function isFreshFood(category: FoodCategory, shelfLifeDays: number | null): boolean {
  return FRESH_CATEGORIES.has(category) || (shelfLifeDays !== null && shelfLifeDays <= FRESH_SHELF_LIFE_DAYS);
}

/** Food bought `ageDays` ago can still be eaten tomorrow, when a new plan starts. */
export const keepsUntilTomorrow = (ageDays: number, shelfLifeDays: number | null): boolean => shelfLifeDays === null || ageDays < shelfLifeDays;

export interface Leftover extends FoodGrams {
  /** Grams the user should have bought. An estimate: the app does not know what was really bought. */
  boughtGrams: number;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * What should be left at home: saved at home + bought - used. Never below 0.
 * `lists`: the grocery lists the user may have shopped from. For each food the largest amount counts, as in `alsoBuy`.
 */
export function estimateLeftovers(pantry: FoodGrams[], lists: Pick<GroceryLine, 'foodId' | 'toBuyGrams' | 'packGrams'>[][], used: FoodGrams[]): Leftover[] {
  const saved = new Map(pantry.map((p) => [p.foodId, p.grams]));
  const eaten = new Map(used.map((u) => [u.foodId, u.grams]));
  const bought = new Map<string, number>();
  for (const line of lists.flat()) bought.set(line.foodId, Math.max(bought.get(line.foodId) ?? 0, line.toBuyGrams, line.packGrams));
  return [...new Set([...saved.keys(), ...bought.keys()])]
    .map((foodId) => {
      const boughtGrams = bought.get(foodId) ?? 0;
      return { foodId, boughtGrams, grams: round1(Math.max(0, (saved.get(foodId) ?? 0) + boughtGrams - (eaten.get(foodId) ?? 0))) };
    })
    .filter((food) => food.grams > 0);
}
