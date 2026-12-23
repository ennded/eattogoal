import { describe, expect, it } from 'vitest';
import { buildGroceryList } from './groceryList.js';
import { groceryListResponseSchema, pantryResponseSchema } from './responses.js';

const DAL = '507f1f77bcf86cd799439011';
const SALT = '507f1f77bcf86cd799439012';

function body(overrides: Record<string, unknown> = {}) {
  const list = buildGroceryList(
    [
      { foodId: DAL, name: 'Toor dal', grams: 700 },
      { foodId: SALT, name: 'Salt', grams: 20 },
    ],
    [],
    [{ id: 'i1', name: 'Toor dal', foodIds: [DAL], packSizes: [{ label: '500 g', grams: 500 }], shelfLifeDays: 180, pricePer100g: 18, priceSource: 'mock' }],
  );
  return { planId: DAL, weekStart: '2026-12-21', householdSize: 2, ...list, ...overrides };
}

describe('groceryListResponseSchema', () => {
  it('accepts what the API builds, with a missing price as null', () => {
    const parsed = groceryListResponseSchema.parse(body());
    expect(parsed.items.map((i) => [i.name, i.costInr, i.isEstimate])).toEqual([
      ['Salt', null, false],
      ['Toor dal', 180, true],
    ]);
    expect(parsed.unpricedCount).toBe(1);
  });

  it('refuses a bad body', () => {
    expect(groceryListResponseSchema.safeParse(body({ totalCostInr: '180' })).success).toBe(false);
    expect(groceryListResponseSchema.safeParse(body({ planId: 'x' })).success).toBe(false);
    expect(groceryListResponseSchema.safeParse(body({ items: [{ name: 'Dal' }] })).success).toBe(false);
  });
});

describe('pantryResponseSchema', () => {
  it('accepts a pantry and refuses a row without grams', () => {
    expect(pantryResponseSchema.parse({ items: [{ foodId: DAL, name: 'Toor dal', grams: 250 }] }).items).toHaveLength(1);
    expect(pantryResponseSchema.safeParse({ items: [{ foodId: DAL, name: 'Toor dal' }] }).success).toBe(false);
  });
});
