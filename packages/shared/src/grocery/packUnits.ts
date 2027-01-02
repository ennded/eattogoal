import { GRAMS_PER_EGG, mlToGrams } from '../nutrition/units.js';
import type { FoodCategory } from '../schemas/enums.js';
import type { PackUnit } from '../schemas/groceryItem.js';

// Packs the way shops sell them (12 eggs, 500 ml, 1 kg), turned into grams. Only with a conversion that has a source.

const ML_PER_US_CUP = 236.588;

/**
 * Grams in one US cup, from USDA FoodData Central (SR Legacy). The same numbers are in apps/api/data/usdaWeights.json, with
 * the USDA ids, and a test there keeps the two equal. Food that is not here cannot be priced in ml: never guess a weight.
 */
export const USDA_CUP_GRAMS: Readonly<Record<string, number>> = {
  Milk: 244,
  'Coconut Milk': 226,
  Cream: 240,
  Ghee: 205,
  'Mustard Oil': 218,
  'Sunflower Oil': 218,
  'Coconut Oil': 218,
  'Peanut Oil': 216,
  'Sesame Oil': 218,
  'Olive Oil': 216,
  'Orange Juice': 248,
  'Apple Juice': 248,
};

export interface PackFood {
  name: string;
  category: FoodCategory;
}

/** Grams in 1 ml. null: there is no source for this food. */
export function gramsPerMl(food: PackFood): number | null {
  const cup = Object.hasOwn(USDA_CUP_GRAMS, food.name) ? USDA_CUP_GRAMS[food.name]! : null;
  return cup === null ? null : Math.round((cup / ML_PER_US_CUP) * 1000) / 1000;
}

/** Eggs by count, milk and oils by volume or weight, everything else by weight. The first is the usual one. */
export function packUnitsFor(food: PackFood): PackUnit[] {
  if (food.category === 'egg') return ['piece'];
  return gramsPerMl(food) === null ? ['g', 'kg'] : ['ml', 'l', 'g', 'kg'];
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** The grams of a pack. null: this food is not sold in this unit, or the amount makes no sense (half an egg). */
export function packToGrams(amount: number, unit: PackUnit, units: readonly PackUnit[], perMl: number | null): number | null {
  if (!(amount > 0) || !units.includes(unit)) return null;
  if (unit === 'piece') return Number.isInteger(amount) ? amount * GRAMS_PER_EGG : null;
  if (unit === 'g') return round1(amount);
  if (unit === 'kg') return round1(amount * 1000);
  return perMl === null ? null : mlToGrams(unit === 'l' ? amount * 1000 : amount, perMl);
}

/** How to show a pack that was saved in grams only. */
export function gramsToPack(grams: number, units: readonly PackUnit[]): { amount: number; unit: PackUnit } {
  if (units.includes('piece')) return { amount: Math.max(1, Math.round(grams / GRAMS_PER_EGG)), unit: 'piece' };
  return grams >= 1000 ? { amount: grams / 1000, unit: 'kg' } : { amount: grams, unit: 'g' };
}

/** "500 g", "1 litre", "12 eggs". */
export function packLabel(amount: number, unit: PackUnit): string {
  if (unit === 'piece') return amount === 1 ? '1 egg' : `${amount} eggs`;
  if (unit === 'l') return amount === 1 ? '1 litre' : `${amount} litres`;
  return `${amount} ${unit}`;
}

export const pricePer100g = (priceInr: number, grams: number): number => Math.round((priceInr / grams) * 100 * 10_000) / 10_000;
