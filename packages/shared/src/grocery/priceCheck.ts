import type { FoodCategory } from '../schemas/enums.js';
import type { PriceSource, PriceStatus } from '../schemas/groceryItem.js';
import type { GroceryLine, GroceryList } from './groceryList.js';

// How far a saved price can be trusted: its age, and the range the grocery estimate is shown in.

/** Vegetables, fruit, eggs, and chicken and fish (`meat`): their shop price moves every week. */
const FRESH_PRICE: ReadonlySet<FoodCategory> = new Set<FoodCategory>(['vegetable', 'fruit', 'egg', 'meat']);
export const FRESH_PRICE_DAYS = 7;
export const OTHER_PRICE_DAYS = 30;

/** How far the shop can be from a saved price, up or down. Our own estimate, not measured. */
export const PRICE_SPREAD: Record<PriceStatus, number> = { ok: 0.1, old: 0.2, sample: 0.3 };
const ROUND_TO_INR = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

/** A price is good for this many days. For an item that sells several foods: the shortest. */
export const maxPriceAgeDays = (categories: readonly (FoodCategory | undefined)[]): number =>
  categories.some((c) => c !== undefined && FRESH_PRICE.has(c)) ? FRESH_PRICE_DAYS : OTHER_PRICE_DAYS;

/** A price without a check date counts as a sample: nobody can say where it came from. */
export const isSamplePrice = (price: { priceSource: PriceSource; priceCheckedOn?: string | null }): boolean => price.priceSource === 'mock' || !price.priceCheckedOn;

/** Days are YYYY-MM-DD in India. A price checked exactly `maxAgeDays` ago is still good. */
export function priceStatus(price: { priceSource: PriceSource; priceCheckedOn?: string | null }, maxAgeDays: number, today: string): PriceStatus {
  if (isSamplePrice(price)) return 'sample';
  return (Date.parse(today) - Date.parse(price.priceCheckedOn!)) / DAY_MS > maxAgeDays ? 'old' : 'ok';
}

/** What is known about the prices behind a grocery total. */
export interface PriceCheck {
  /** The total is likely between these. Whole tens of rupees. Foods without a price are not in here. */
  lowInr: number;
  highInr: number;
  /** The oldest check date of the real prices. null: there is no real price. */
  oldestOn: string | null;
  /** Items to buy that have a price, and how many of those are samples or old. */
  pricedCount: number;
  sampleCount: number;
  oldCount: number;
}

/** Adds the range and the marks to a list. The costs and the packs stay as they are. */
export function withPriceCheck<T extends GroceryList>(list: T, categoryOf: ReadonlyMap<string, FoodCategory>, today: string): T & { prices: PriceCheck } {
  let low = 0;
  let high = 0;
  const prices: PriceCheck = { lowInr: 0, highInr: 0, oldestOn: null, pricedCount: 0, sampleCount: 0, oldCount: 0 };
  const items = list.items.map((line): GroceryLine => {
    if (line.toBuyGrams <= 0 || line.costInr === null) return line;
    const status: PriceStatus = line.isEstimate
      ? 'sample'
      : priceStatus({ priceSource: 'manual', priceCheckedOn: line.priceCheckedOn }, maxPriceAgeDays([categoryOf.get(line.foodId)]), today);
    low += line.costInr * (1 - PRICE_SPREAD[status]);
    high += line.costInr * (1 + PRICE_SPREAD[status]);
    prices.pricedCount += 1;
    if (status === 'sample') prices.sampleCount += 1;
    else if (prices.oldestOn === null || line.priceCheckedOn! < prices.oldestOn) prices.oldestOn = line.priceCheckedOn!;
    if (status !== 'old') return line;
    prices.oldCount += 1;
    return { ...line, isOldPrice: true };
  });
  // Cents of float noise must not push a round number to the next ten.
  prices.lowInr = Math.floor(Math.round(low * 100) / 100 / ROUND_TO_INR) * ROUND_TO_INR;
  prices.highInr = Math.ceil(Math.round(high * 100) / 100 / ROUND_TO_INR) * ROUND_TO_INR;
  return { ...list, items, prices };
}

export type BudgetState = 'within' | 'close' | 'over';

/** within: also the top of the range fits. close: only the middle (the total) fits. over: the middle is above the budget. */
export function budgetState(totalInr: number, highInr: number, budgetInr: number): BudgetState {
  if (Math.round(totalInr) > budgetInr) return 'over';
  return highInr > budgetInr ? 'close' : 'within';
}
