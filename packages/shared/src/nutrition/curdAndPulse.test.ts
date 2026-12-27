import { describe, expect, it } from 'vitest';
import { computeRecipeNutrition, type FoodNutritionSource } from './computeRecipeNutrition.js';
import { mixesCurdAndPulse } from './curdAndPulse.js';

const named = (...names: string[]) => names.map((name) => ({ name }));

describe('curd with dal, besan or soya', () => {
  it.each(['Toor Dal', 'Moong Dal', 'Urad Dal', 'Masoor Dal', 'Besan (Gram Flour)', 'Chickpeas (Chana)', 'Rajma', 'Chawli', 'Green Peas', 'Soya Chunks', 'Tofu'])('curd with %s is a mix', (name) => {
    expect(mixesCurdAndPulse(named('Curd', name))).toBe(true);
    expect(mixesCurdAndPulse(named('Low-Fat Curd', 'Rice', name))).toBe(true);
  });

  it('curd or dal alone, and other milk foods with dal, are not', () => {
    for (const foods of [['Curd', 'Rice', 'Cucumber'], ['Toor Dal', 'Rice'], ['Paneer', 'Moong Dal'], ['Ghee', 'Toor Dal'], ['Milk', 'Oats'], ['Curd', 'Peanuts']]) {
      expect(mixesCurdAndPulse(named(...foods)), foods.join()).toBe(false);
    }
  });

  it('a pulse with an unusual name is found by its category', () => {
    expect(mixesCurdAndPulse([{ name: 'Dahi' }, { name: 'Kulith', category: 'pulse' }])).toBe(true);
  });

  it('makes the recipe not Jain-safe, even when every food is', () => {
    const food = (name: string): FoodNutritionSource => ({ name, per100g: { kcal: 100, protein: 5, carbs: 10, fat: 2, fibre: 1 }, dietType: 'veg', jainSafe: true, allergens: [] });
    const foods = { curd: food('Low-Fat Curd'), besan: food('Besan (Gram Flour)'), rice: food('Rice') };
    const jain = (...ids: string[]) => computeRecipeNutrition({ ingredients: ids.map((foodId) => ({ foodId, rawGrams: 50 })), seasonings: [] }, foods).jainSafe;
    expect([jain('curd', 'rice'), jain('besan', 'rice'), jain('curd', 'besan')]).toEqual([true, true, false]);
  });
});
