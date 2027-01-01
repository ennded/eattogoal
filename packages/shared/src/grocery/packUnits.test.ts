import { describe, expect, it } from 'vitest';
import { gramsPerMl, gramsToPack, packLabel, packToGrams, packUnitsFor, pricePer100g, type PackFood } from './packUnits.js';

const EGG: PackFood = { name: 'Egg', category: 'egg' };
const MILK: PackFood = { name: 'Milk', category: 'dairy' };
const OIL: PackFood = { name: 'Mustard Oil', category: 'fat_oil' };
const RICE: PackFood = { name: 'Rice', category: 'grain' };
const grams = (food: PackFood, amount: number, unit: Parameters<typeof packToGrams>[1]) => packToGrams(amount, unit, packUnitsFor(food), gramsPerMl(food));

describe('packs as shops sell them', () => {
  it('eggs by count, 50 g each', () => {
    expect([6, 12, 30].map((n) => grams(EGG, n, 'piece'))).toEqual([300, 600, 1500]);
    expect(grams(EGG, 2.5, 'piece')).toBeNull();
    expect(grams(EGG, 600, 'g')).toBeNull();
  });
  it('milk and oil by volume, with the USDA cup weight', () => {
    expect(grams(MILK, 500, 'ml')).toBe(515.5);
    expect(grams(MILK, 1, 'l')).toBe(1031);
    expect(grams(OIL, 1, 'l')).toBe(921);
    expect(grams(OIL, 500, 'g')).toBe(500);
  });
  it('other food only by weight: nothing is guessed', () => {
    expect(grams(RICE, 5, 'kg')).toBe(5000);
    for (const unit of ['ml', 'l', 'piece'] as const) expect(grams(RICE, 5, unit)).toBeNull();
    expect(packUnitsFor({ name: 'Rice Bran Oil', category: 'fat_oil' })).toEqual(['g', 'kg']); // no source
  });
  it('shows a pack that was saved in grams, and labels', () => {
    expect(gramsToPack(600, packUnitsFor(EGG))).toEqual({ amount: 12, unit: 'piece' });
    expect(gramsToPack(1500, packUnitsFor(RICE))).toEqual({ amount: 1.5, unit: 'kg' });
    expect([packLabel(12, 'piece'), packLabel(1, 'l'), packLabel(500, 'ml')]).toEqual(['12 eggs', '1 litre', '500 ml']);
    expect(pricePer100g(47, 300)).toBe(15.6667);
  });
});
