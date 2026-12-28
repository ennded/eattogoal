import { describe, expect, it } from 'vitest';
import { buildGroceryList, type ShopItem } from './groceryList.js';
import { estimateLeftovers, isFreshFood, keepsUntilTomorrow } from './leftovers.js';
import { confirmPantryRequestSchema } from './schema.js';

const atta: ShopItem = { id: 'i', name: 'Atta', foodIds: ['atta'], packSizes: [{ label: '1kg', grams: 1000 }], shelfLifeDays: 180, pricePer100g: 5, priceSource: 'mock' };
const list = (grams: number, home: number) => buildGroceryList([{ foodId: 'atta', name: 'Atta', grams }], [{ foodId: 'atta', grams: home }], [atta]).items;

describe('estimateLeftovers', () => {
  it('is home + full packs - used, and week 2 then buys only what is missing', () => {
    const [left] = estimateLeftovers([{ foodId: 'atta', grams: 200 }], [list(900, 200)], [{ foodId: 'atta', grams: 900 }]);
    expect(left).toEqual({ foodId: 'atta', grams: 300, boughtGrams: 1000 });
    expect(list(900, left!.grams)[0]!.toBuyGrams).toBe(600);
  });
  it('is never below 0: a food that is used up is left out', () => {
    expect(estimateLeftovers([{ foodId: 'atta', grams: 200 }], [], [{ foodId: 'atta', grams: 900 }])).toEqual([]);
  });
  it('two lists of one week: the larger amount counts, not both', () => {
    expect(estimateLeftovers([], [list(900, 0), list(1500, 0)], [])).toEqual([{ foodId: 'atta', grams: 2000, boughtGrams: 2000 }]);
  });
  it('food that is not on the list stays as it is', () => {
    expect(estimateLeftovers([{ foodId: 'salt', grams: 50 }], [list(900, 0)], [{ foodId: 'atta', grams: 1000 }])).toEqual([{ foodId: 'salt', grams: 50, boughtGrams: 0 }]);
  });
});

describe('fresh food', () => {
  it('is dairy, meat, or anything that keeps 7 days or less', () => {
    expect([isFreshFood('dairy', null), isFreshFood('meat', 30), isFreshFood('vegetable', 7)]).toEqual([true, true, true]);
    expect([isFreshFood('vegetable', 10), isFreshFood('grain', null), isFreshFood('fat_oil', 180)]).toEqual([false, false, false]);
  });
  it('must still be good tomorrow', () => {
    expect([keepsUntilTomorrow(1, 2), keepsUntilTomorrow(2, 2), keepsUntilTomorrow(99, null)]).toEqual([true, false, true]);
  });
});

it('confirming needs the time of the estimate, and no food twice', () => {
  const food = { foodId: '65a1f0c2e4b0a1b2c3d4e510', grams: 5 };
  const asOf = '2026-06-15T06:00:00.000Z';
  expect(confirmPantryRequestSchema.safeParse({ asOf, items: [food] }).success).toBe(true);
  expect(confirmPantryRequestSchema.safeParse({ items: [food] }).success).toBe(false);
  expect(confirmPantryRequestSchema.safeParse({ asOf, items: [food, food] }).success).toBe(false);
});
