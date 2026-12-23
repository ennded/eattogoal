import type { GroceryLineResponse, GroceryListResponse, PantryResponse } from '@eat2goal/shared';
import { PLAN_ID } from './planBody';

// Made-up foods and prices. Mock data only.
export const RICE = '507f1f77bcf86cd7994390a1';
export const DAL = '507f1f77bcf86cd7994390a2';
export const SALT = '507f1f77bcf86cd7994390a3';
export const GHEE = '507f1f77bcf86cd7994390a4';
/** In the pantry, not in this plan. */
export const ONION = '507f1f77bcf86cd7994390a5';

function line(overrides: Partial<GroceryLineResponse> & Pick<GroceryLineResponse, 'foodId' | 'name'>): GroceryLineResponse {
  return {
    neededGrams: 100, pantryGrams: 0, toBuyGrams: 100, itemName: overrides.name, packs: [], packGrams: 0,
    leftoverGrams: 0, costInr: 0, shelfLifeDays: 180, isEstimate: false,
    ...overrides,
  };
}

/** Rice: a mock price. Toor dal: a real price. Rock salt: no price. Ghee: fully at home. */
export const riceLine = line({
  foodId: RICE, name: 'Basmati rice', neededGrams: 1400, toBuyGrams: 1400,
  packs: [{ label: '1 kg', grams: 1000, count: 1 }, { label: '500 g', grams: 500, count: 1 }], packGrams: 1500, leftoverGrams: 100,
  costInr: 180, isEstimate: true,
});
export const dalLine = line({
  foodId: DAL, name: 'Toor dal', neededGrams: 700, toBuyGrams: 700,
  packs: [{ label: '500 g', grams: 500, count: 2 }], packGrams: 1000, leftoverGrams: 300, costInr: 170,
});
export const saltLine = line({ foodId: SALT, name: 'Rock salt', neededGrams: 30, toBuyGrams: 30, itemName: null, costInr: null, shelfLifeDays: null });
export const gheeLine = line({ foodId: GHEE, name: 'Ghee', neededGrams: 200, pantryGrams: 500, toBuyGrams: 0, costInr: 0 });

/** A list as the API builds it: totals are worked out from the lines. */
export function groceryBody(items: GroceryLineResponse[] = [riceLine, gheeLine, saltLine, dalLine]): GroceryListResponse {
  return {
    planId: PLAN_ID,
    weekStart: '2026-12-07',
    householdSize: 2,
    items,
    totalCostInr: items.reduce((sum, i) => sum + (i.costInr ?? 0), 0),
    usedCostInr: 0,
    hasEstimates: items.some((i) => i.isEstimate),
    unpricedCount: items.filter((i) => i.costInr === null).length,
  };
}

/** Toor dal fully at home: no packs, no cost. */
export const dalAtHome = { ...dalLine, pantryGrams: 700, toBuyGrams: 0, packs: [], packGrams: 0, leftoverGrams: 0, costInr: 0 };

export function pantryBody(items: { foodId: string; grams: number }[]): PantryResponse {
  const names: Record<string, string> = { [RICE]: 'Basmati rice', [DAL]: 'Toor dal', [SALT]: 'Rock salt', [GHEE]: 'Ghee', [ONION]: 'Onion' };
  return { items: items.map((i) => ({ ...i, name: names[i.foodId] ?? 'Food' })) };
}
