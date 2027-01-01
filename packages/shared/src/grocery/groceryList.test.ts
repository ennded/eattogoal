import { describe, expect, it } from 'vitest';
import { alsoBuy, buildGroceryList, choosePacks, mealNeeds, smallestPackInr, subtractPantry, sumNeeds, totalNeeds, type ShopItem } from './groceryList.js';
import { savePantryRequestSchema } from './schema.js';

const kg = (label: string, grams: number) => ({ label, grams });
const ONE_AND_FIVE = [kg('1kg', 1000), kg('5kg', 5000)];

function item(foodId: string, overrides: Partial<ShopItem> = {}): ShopItem {
  return { id: `i-${foodId}`, name: `${foodId} pack`, foodIds: [foodId], packSizes: [kg('1kg', 1000)], shelfLifeDays: 30, pricePer100g: 10, priceSource: 'manual', priceCheckedOn: '2026-12-20', ...overrides };
}
const need = (foodId: string, grams: number) => ({ foodId, name: foodId, grams });

describe('sumNeeds', () => {
  const recipes = [
    { id: 'dal', ingredients: [{ foodId: 'toor', rawGrams: 50 }, { foodId: 'rice', rawGrams: 70 }] },
    { id: 'pulao', ingredients: [{ foodId: 'rice', rawGrams: 80 }] },
  ];
  const sides = [{ id: 'curd', rawGrams: 150 }];
  const meal = (recipeId: string | null, portion = 1, kind: 'recipe' | 'side' | 'treat' = 'recipe') => ({ slot: 'lunch' as const, kind, recipeId, portion });

  it('is rawGrams x portion x household size, added up per food over the days', () => {
    const days = [{ meals: [meal('dal', 1.5), meal('curd', 1, 'side')] }, { meals: [meal('pulao'), meal(null, 1, 'treat')] }];
    expect(sumNeeds(days, { recipes, sides }, 2)).toEqual([
      { foodId: 'toor', grams: 150 }, // 50 x 1.5 x 2
      { foodId: 'rice', grams: 370 }, // (70 x 1.5 + 80) x 2
      { foodId: 'curd', grams: 300 },
    ]);
  });
  it('throws when a recipe or side is missing, instead of giving a short list', () => {
    expect(() => sumNeeds([{ meals: [meal('gone')] }], { recipes, sides }, 1)).toThrow(RangeError);
    expect(() => sumNeeds([{ meals: [meal('gone', 1, 'side')] }], { recipes, sides }, 1)).toThrow(RangeError);
  });
});

describe('mealNeeds and totalNeeds', () => {
  it('meal by meal gives the same total as the whole week, without rounding in between', () => {
    const recipes = [{ id: 'tea', ingredients: [{ foodId: 'sugar', rawGrams: 1.04 }] }];
    const cup = { slot: 'snack' as const, kind: 'recipe' as const, recipeId: 'tea', portion: 1 };
    const days = Array.from({ length: 5 }, () => ({ meals: [cup] }));
    const parts = days.map((d) => mealNeeds(d.meals, { recipes, sides: [] }, 1));
    expect(totalNeeds(parts)).toEqual([{ foodId: 'sugar', grams: 5.2 }]);
    expect(totalNeeds(parts)).toEqual(sumNeeds(days, { recipes, sides: [] }, 1));
    expect(totalNeeds([])).toEqual([]);
  });
});

describe('alsoBuy', () => {
  const list = (needs: [string, number][], pantry: { foodId: string; grams: number }[] = []) =>
    buildGroceryList(needs.map(([id, grams]) => need(id, grams)), pantry, [item('rice'), item('dal', { packSizes: [kg('200g', 200)] })]).items;

  it('has the new foods, and more of a food only when the packs on the old list are too small', () => {
    const before = list([['rice', 600], ['dal', 350]]);
    expect(alsoBuy(list([['rice', 900], ['dal', 450], ['paneer', 200]]), before)).toEqual([
      { foodId: 'dal', name: 'dal', grams: 50 }, // they had 2 packs of 200 g
      { foodId: 'paneer', name: 'paneer', grams: 200 },
    ]);
  });
  it('says nothing about food that is at home, that is needed less, or that was on the list from the approval', () => {
    const approval = list([['rajma', 150], ['rice', 600]]);
    const before = list([['rice', 600]]);
    expect(alsoBuy(list([['rajma', 150], ['rice', 200]]), before, approval)).toEqual([]);
    expect(alsoBuy(list([['paneer', 200]], [{ foodId: 'paneer', grams: 150 }]), before)).toEqual([{ foodId: 'paneer', name: 'paneer', grams: 50 }]);
    expect(alsoBuy(list([['paneer', 200]], [{ foodId: 'paneer', grams: 500 }]), before)).toEqual([]);
  });
});

describe('subtractPantry', () => {
  it.each([[500, 200, 300], [500, 500, 0], [500, 900, 0], [500, 0, 500], [0.3, 0.1, 0.2]])('%s g needed, %s g at home: buy %s g', (needed, stock, buy) => {
    expect(subtractPantry(needed, stock)).toBe(buy);
  });
});

describe('choosePacks', () => {
  it('rounds up to whole packs', () => {
    expect(choosePacks(1, [kg('200g', 200)])).toEqual([{ label: '200g', grams: 200, count: 1 }]);
    expect(choosePacks(200, [kg('200g', 200)])).toEqual([{ label: '200g', grams: 200, count: 1 }]);
    expect(choosePacks(200.1, [kg('200g', 200)])).toEqual([{ label: '200g', grams: 200, count: 2 }]);
  });
  it('takes the fewest extra grams, then the fewest packs', () => {
    expect(choosePacks(500, ONE_AND_FIVE)).toEqual([{ label: '1kg', grams: 1000, count: 1 }]);
    expect(choosePacks(4500, ONE_AND_FIVE)).toEqual([{ label: '5kg', grams: 5000, count: 1 }]);
    expect(choosePacks(6200, ONE_AND_FIVE)).toEqual([{ label: '5kg', grams: 5000, count: 1 }, { label: '1kg', grams: 1000, count: 2 }]);
    // Largest first would give 500 + 200 = 700. Two packs of 300 fit exactly.
    expect(choosePacks(600, [kg('500g', 500), kg('300g', 300), kg('200g', 200)])).toEqual([{ label: '300g', grams: 300, count: 2 }]);
  });
  it('always covers the need', () => {
    for (const sizes of [ONE_AND_FIVE, [kg('a', 250), kg('b', 400)], [kg('c', 333.3)]]) {
      for (let grams = 1; grams < 7000; grams += 487) {
        const total = choosePacks(grams, sizes)!.reduce((s, p) => s + p.grams * p.count, 0);
        expect(total).toBeGreaterThanOrEqual(grams);
        expect(total - grams).toBeLessThanOrEqual(Math.min(...sizes.map((s) => s.grams)));
      }
    }
  });
  it('needs no pack for 0 g, and gives null without a usable pack', () => {
    expect(choosePacks(0, ONE_AND_FIVE)).toEqual([]);
    expect(choosePacks(10, [])).toBeNull();
  });
});

describe('buildGroceryList', () => {
  it('subtracts the pantry, rounds to packs, and adds up the cost', () => {
    const list = buildGroceryList([need('rice', 1400), need('dal', 300)], [{ foodId: 'rice', grams: 200 }, { foodId: 'salt', grams: 50 }], [item('rice', { pricePer100g: 6 }), item('dal', { packSizes: [kg('500g', 500)], pricePer100g: 12 })]);
    expect(list.items.map((l) => l.name)).toEqual(['dal', 'rice']);
    expect(list.items[1]).toEqual({
      foodId: 'rice', name: 'rice', neededGrams: 1400, pantryGrams: 200, toBuyGrams: 1200, itemName: 'rice pack',
      packs: [{ label: '1kg', grams: 1000, count: 2 }], packGrams: 2000, leftoverGrams: 800, costInr: 120, shelfLifeDays: 30, isEstimate: false, priceCheckedOn: '2026-12-20',
    });
    expect(list.totalCostInr).toBe(180); // 2 kg x 6 + 500 g x 12
    expect(list.usedCostInr).toBe(108); // 1200 g x 6 + 300 g x 12
    expect([list.hasEstimates, list.unpricedCount]).toEqual([false, 0]);
  });
  it('marks mock prices as estimates', () => {
    const list = buildGroceryList([need('rice', 100), need('dal', 100)], [], [item('rice', { priceSource: 'mock' }), item('dal')]);
    expect(list.items.map((l) => [l.name, l.isEstimate])).toEqual([['dal', false], ['rice', true]]);
    expect(list.hasEstimates).toBe(true);
  });
  it('keeps a food the pantry covers, with nothing to buy', () => {
    const list = buildGroceryList([need('rice', 100)], [{ foodId: 'rice', grams: 100 }], [item('rice', { priceSource: 'mock' })]);
    expect(list.items[0]).toMatchObject({ toBuyGrams: 0, packs: [], costInr: 0, leftoverGrams: 0, isEstimate: false });
    expect(list).toMatchObject({ totalCostInr: 0, usedCostInr: 0, hasEstimates: false });
  });
  it('counts a food without a price, and does not hide it', () => {
    const list = buildGroceryList([need('saffron', 5), need('rice', 100), need('salt', 5)], [{ foodId: 'salt', grams: 5 }], [item('rice')]);
    expect(list.items.find((l) => l.name === 'saffron')).toMatchObject({ toBuyGrams: 5, itemName: null, costInr: null });
    expect(list.unpricedCount).toBe(1); // salt is at home, so its price does not matter
    expect(list.totalCostInr).toBe(100);
  });
  it('picks the item with the cheapest total, not the cheapest price per 100 g', () => {
    const big = item('rice', { id: 'big', packSizes: [kg('5kg', 5000)], pricePer100g: 5 }); // Rs 250
    const small = item('rice', { id: 'small', packSizes: [kg('1kg', 1000)], pricePer100g: 7 }); // Rs 70
    expect(buildGroceryList([need('rice', 600)], [], [big, small]).items[0]?.costInr).toBe(70);
    expect(buildGroceryList([need('rice', 4800)], [], [big, small]).items[0]?.costInr).toBe(250);
  });
});

describe('savePantryRequestSchema', () => {
  const ID = '507f1f77bcf86cd799439011';
  const ok = (items: unknown) => savePantryRequestSchema.safeParse({ items }).success;
  it('takes foods with grams above 0, once each, and no other fields', () => {
    expect(ok([])).toBe(true);
    expect(ok([{ foodId: ID, grams: 250 }])).toBe(true);
    for (const grams of [0, -5, 100_001, '5']) expect(ok([{ foodId: ID, grams }])).toBe(false);
    expect(ok([{ foodId: ID, grams: 5 }, { foodId: ID.toUpperCase(), grams: 5 }])).toBe(false);
    expect(ok([{ foodId: ID, grams: 5, price: 1 }])).toBe(false);
  });
});

describe('smallestPackInr', () => {
  const rice = item('rice', { packSizes: ONE_AND_FIVE, pricePer100g: 6 });
  it('is the price of the cheapest pack, less the part of it that is at home', () => {
    expect(smallestPackInr('rice', [], [rice])).toBe(60);
    expect(smallestPackInr('rice', [{ foodId: 'rice', grams: 500 }], [rice])).toBe(30);
    expect(smallestPackInr('rice', [{ foodId: 'rice', grams: 3000 }], [rice])).toBe(0);
    expect(smallestPackInr('rice', [], [rice, item('rice', { id: 'small', packSizes: [kg('500g', 500)], pricePer100g: 7 })])).toBe(35);
  });
  it('a food without a price is not cheap', () => {
    expect(smallestPackInr('saffron', [], [rice])).toBeGreaterThan(10_000);
  });
});
