/**
 * Recipes store raw grams only. The cooked weight is computed with the food's yield factor
 * (cooked grams from 1 g raw), never stored, so the two can never disagree.
 * Nutrition, cost and the grocery list use raw grams and do not need the yield factor.
 */

const round1 = (value: number) => Math.round(value * 10) / 10;

function checkFactor(yieldFactor: number): void {
  if (!(yieldFactor > 0)) throw new RangeError('yieldFactor must be above 0');
}

/** 71 g raw rice x 2.8 = 198.8 g cooked. */
export function rawToCookedGrams(rawGrams: number, yieldFactor: number): number {
  checkFactor(yieldFactor);
  return round1(rawGrams * yieldFactor);
}

/** 200 g cooked rice / 2.8 = 71.4 g raw. */
export function cookedToRawGrams(cookedGrams: number, yieldFactor: number): number {
  checkFactor(yieldFactor);
  return round1(cookedGrams / yieldFactor);
}
