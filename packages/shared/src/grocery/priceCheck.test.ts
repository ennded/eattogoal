import { describe, expect, it } from 'vitest';
import type { FoodCategory } from '../schemas/enums.js';
import { buildGroceryList, type ShopItem } from './groceryList.js';
import { budgetState, maxPriceAgeDays, priceStatus, withPriceCheck } from './priceCheck.js';

// Made-up prices.
const TODAY = '2027-01-31';
const shop = (foodId: string, extra: Partial<ShopItem> = {}): ShopItem => ({
  id: `i-${foodId}`, name: `${foodId} pack`, foodIds: [foodId], packSizes: [{ label: '1 kg', grams: 1000 }], shelfLifeDays: 30,
  pricePer100g: 10, priceSource: 'manual', priceCheckedOn: TODAY, ...extra,
});
const CATEGORIES = new Map<string, FoodCategory>([['rice', 'grain'], ['tomato', 'vegetable'], ['dal', 'pulse']]);
const check = (items: ShopItem[], pantry: { foodId: string; grams: number }[] = []) =>
  withPriceCheck(buildGroceryList(items.map((i) => ({ foodId: i.foodIds[0]!, name: i.foodIds[0]!, grams: 500 })), pantry, items), CATEGORIES, TODAY);

describe('priceStatus', () => {
  const real = (priceCheckedOn?: string) => ({ priceSource: 'manual' as const, priceCheckedOn });

  it.each([
    ['vegetable', '2027-01-24', 'ok'], ['vegetable', '2027-01-23', 'old'],
    ['fruit', '2027-01-23', 'old'], ['egg', '2027-01-23', 'old'],
    ['meat', '2027-01-23', 'old'], // chicken and fish
    ['grain', '2027-01-01', 'ok'], ['grain', '2026-12-31', 'old'], ['dairy', '2027-01-23', 'ok'],
  ] as const)('%s checked on %s is %s', (category, day, status) => {
    expect(priceStatus(real(day), maxPriceAgeDays([category]), TODAY)).toBe(status);
  });

  it('a sample is always a sample, and so is a price without a date', () => {
    expect(priceStatus({ priceSource: 'mock', priceCheckedOn: TODAY }, 30, TODAY)).toBe('sample');
    expect(priceStatus(real(), 30, TODAY)).toBe('sample');
  });

  it('an item for several foods has the shortest limit', () => {
    expect(maxPriceAgeDays(['grain', 'fruit'])).toBe(7);
    expect(maxPriceAgeDays([])).toBe(30);
  });
});

describe('withPriceCheck', () => {
  it('10% for a checked price, 20% for an old one, 30% for a sample', () => {
    expect(check([shop('rice')]).prices).toMatchObject({ lowInr: 90, highInr: 110, sampleCount: 0, oldCount: 0 });
    expect(check([shop('rice', { priceCheckedOn: '2026-12-01' })]).prices).toMatchObject({ lowInr: 80, highInr: 120, oldCount: 1 });
    expect(check([shop('rice', { priceSource: 'mock', priceCheckedOn: undefined })]).prices).toMatchObject({ lowInr: 70, highInr: 130, sampleCount: 1 });
  });

  it('adds up the items, finds the oldest real date and marks the lines', () => {
    const list = check([shop('rice', { priceCheckedOn: '2027-01-10' }), shop('tomato', { priceCheckedOn: '2027-01-20' }), shop('dal', { priceSource: 'mock', priceCheckedOn: undefined })]);
    expect(list.prices).toEqual({ lowInr: 240, highInr: 360, oldestOn: '2027-01-10', pricedCount: 3, sampleCount: 1, oldCount: 1 });
    expect(list.items.map((i) => [i.name, i.isEstimate, i.isOldPrice ?? false])).toEqual([['dal', true, false], ['rice', false, false], ['tomato', false, true]]);
    expect(list.totalCostInr).toBe(300); // the middle is not changed
  });

  it('food at home and food without a price are not in the range', () => {
    expect(check([shop('rice')], [{ foodId: 'rice', grams: 900 }]).prices).toMatchObject({ lowInr: 0, highInr: 0, oldestOn: null, pricedCount: 0 });
    const list = withPriceCheck(buildGroceryList([{ foodId: 'salt', name: 'salt', grams: 10 }], [], []), CATEGORIES, TODAY);
    expect(list.prices.pricedCount).toBe(0);
    expect(list.unpricedCount).toBe(1);
  });
});

describe('pack prices', () => {
  it('a saved pack price is used as it is: a big pack can be cheaper by weight', () => {
    const rice = shop('rice', { packSizes: [{ label: '1 kg', grams: 1000, priceInr: 70 }, { label: '5 kg', grams: 5000, priceInr: 299.5 }], pricePer100g: 7 });
    const cost = (grams: number) => buildGroceryList([{ foodId: 'rice', name: 'rice', grams }], [], [rice]).totalCostInr;
    expect(cost(900)).toBe(70);
    expect(cost(4800)).toBe(299.5);
    expect(cost(5900)).toBe(369.5);
  });
});

describe('budgetState', () => {
  it.each([[300, 360, 400, 'within'], [300, 400, 400, 'within'], [300, 410, 400, 'close'], [400, 480, 400, 'close'], [401, 480, 400, 'over']] as const)(
    'total %s, top %s, budget %s: %s', (total, high, budget, state) => expect(budgetState(total, high, budget)).toBe(state),
  );
});
