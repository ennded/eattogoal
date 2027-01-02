import { describe, expect, it } from 'vitest';
import { SEASONING_ALLERGENS } from '../schemas/seasonings.js';
import { HIDDEN_ALLERGENS, seasoningAllergens } from '../nutrition/allergens.js';
import { dishFit, type FitFood } from './dishFit.js';
import { amountToGrams, homeMeasuresOf } from './homeMeasures.js';
import { MASALA_MIXES, masalaSchema, masalaToSeasonings, seasoningsToMasala } from './masala.js';
import { ownDishItemSchema, saveOwnDishRequestSchema } from './schema.js';

const food = (name: string, extra: Partial<FitFood> = {}): FitFood => ({
  id: name, name, shownName: name, per100g: { kcal: 100, protein: 1, carbs: 1, fat: 1, fibre: 1 }, dietType: 'vegan', jainSafe: true, allergens: [], ...extra,
});
const NO_MASALA = { hing: 'no', mustard_seeds: 'no', sesame_seeds: 'no', mixes: 'no' } as const;

describe('home measures', () => {
  it('turns cups, spoons and sized pieces into grams, only with a sourced weight', () => {
    expect(amountToGrams(1.5, 'cup', 'Wheat Flour (Atta)')).toBe(180);
    expect(amountToGrams(2, 'medium', 'Onion')).toBe(220);
    expect(amountToGrams(75, 'g', 'Anything at all')).toBe(75);
    expect(homeMeasuresOf('Egg')[0]).toEqual({ unit: 'piece', grams: 50 });
  });

  it('never guesses: our own estimates, close matches and unknown foods are in grams only', () => {
    for (const name of ['Toor Dal', 'Soya Chunks', 'Paneer', 'constructor']) expect(homeMeasuresOf(name), name).toEqual([]);
    // USDA has a medium banana, but not "1 piece": a piece is a medium one. Chia seeds have no spoon weight there.
    expect(amountToGrams(1, 'medium', 'Banana')).toBe(118);
    expect(homeMeasuresOf('Chia Seeds')).toEqual([]);
    expect(amountToGrams(1, 'large', 'Potato')).toBeNull();
    expect(amountToGrams(0, 'g', 'Onion')).toBeNull();
  });
});

describe('masala answers', () => {
  it('no answer counts as not sure, with every allergen that masala can hide', () => {
    expect(seasoningAllergens(masalaToSeasonings({}))).toEqual({ contains: [], mayContain: [...HIDDEN_ALLERGENS] });
    expect(masalaToSeasonings({}).every((s) => !s.sure)).toBe(true);
  });

  it('"no" takes the masala out, and "yes" makes it sure', () => {
    expect(masalaToSeasonings(NO_MASALA)).toEqual([]);
    expect(masalaToSeasonings({ ...NO_MASALA, hing: 'yes', mixes: 'yes', mixIds: ['sambar_powder'] })).toEqual([{ id: 'hing', sure: true }, { id: 'sambar_powder', sure: true }]);
  });

  it('a mix the user cannot name may be any mix', () => {
    expect(masalaToSeasonings({ ...NO_MASALA, mixes: 'yes' }).map((s) => s.id)).toEqual(MASALA_MIXES);
    expect(MASALA_MIXES).toHaveLength(Object.keys(SEASONING_ALLERGENS).length - 3);
  });

  it('a copy of a recipe is never surer than the recipe', () => {
    expect(seasoningsToMasala(null)).toEqual({});
    expect(seasoningsToMasala([])).toEqual(NO_MASALA);
    expect(seasoningsToMasala([{ id: 'hing', sure: false }, { id: 'goda_masala', sure: true }])).toEqual({ ...NO_MASALA, hing: 'unsure', mixes: 'yes', mixIds: ['goda_masala'] });
    expect(seasoningsToMasala([{ id: 'chaat_masala', sure: false }, { id: 'goda_masala', sure: true }]).mixes).toBe('unsure');
  });

  it('refuses hing as a mix', () => {
    expect(masalaSchema.safeParse({ mixes: 'yes', mixIds: ['hing'] }).success).toBe(false);
  });
});

describe('dishFit', () => {
  const nobody = { allergens: [], dietType: undefined, avoidFoodIds: [] };
  const plain = { foods: [food('Rice')], seasonings: [], dietType: 'vegan' as const, jainSafe: true };

  it('names the food and the masala behind each allergy', () => {
    const fit = dishFit({ ...plain, foods: [food('Wheat Flour (Atta)', { allergens: ['gluten'] })], seasonings: masalaToSeasonings({ ...NO_MASALA, hing: 'unsure' }) }, { ...nobody, allergens: ['gluten', 'milk'] });
    expect(fit).toMatchObject({ blocked: true, allergies: [{ allergen: 'gluten', foods: ['Wheat Flour (Atta)'], masala: [{ question: 'hing', answer: 'unsure' }] }] });
  });

  it('hing as the only source is left out, and does not block', () => {
    const fit = dishFit({ ...plain, seasonings: masalaToSeasonings({ ...NO_MASALA, hing: 'yes' }) }, { ...nobody, allergens: ['gluten'] });
    expect(fit).toMatchObject({ blocked: false, leaveOut: ['hing'], allergies: [] });
  });

  it('a mix the user is not sure about blocks a mustard allergy, and "no" frees the dish', () => {
    const user = { ...nobody, allergens: ['mustard' as const] };
    const unsure = dishFit({ ...plain, seasonings: masalaToSeasonings({ ...NO_MASALA, mixes: 'unsure' }) }, user);
    expect(unsure.allergies).toEqual([{ allergen: 'mustard', foods: [], masala: [{ question: 'mixes', answer: 'unsure' }] }]);
    expect(dishFit(plain, user).blocked).toBe(false);
  });

  it('says what does not fit the diet, with the Jain rules', () => {
    const onion = food('Onion', { jainSafe: true });
    expect(dishFit({ ...plain, foods: [onion], jainSafe: false }, { ...nobody, dietType: 'jain' }).diet).toEqual({ dietType: 'jain', foods: ['Onion'], masala: [], curdWithPulse: false });
    const both = [food('Curd', { dietType: 'veg' }), food('Toor Dal', { category: 'pulse' })];
    expect(dishFit({ ...plain, foods: both, dietType: 'veg', jainSafe: false }, { ...nobody, dietType: 'jain' }).diet).toMatchObject({ foods: [], curdWithPulse: true });
    expect(dishFit({ ...plain, foods: [food('Egg', { dietType: 'egg' })], dietType: 'egg' }, { ...nobody, dietType: 'veg' }).diet).toMatchObject({ foods: ['Egg'] });
  });

  it('lists foods from "I avoid"', () => {
    expect(dishFit(plain, { ...nobody, avoidFoodIds: ['Rice'] })).toMatchObject({ blocked: true, avoided: ['Rice'] });
  });
});

describe('what may be saved', () => {
  const id = 'a'.repeat(24);
  const body = { saveKey: 'k'.repeat(16), name: ' Palak paratha ', mealTypes: ['lunch'], servings: 2, items: [{ foodId: id, amount: 100, unit: 'g' }], masala: {} };
  it('has limits on text, amounts, ingredients and servings', () => {
    expect(saveOwnDishRequestSchema.parse(body).name).toBe('Palak paratha');
    const wrong = [{ name: '' }, { name: 'x'.repeat(61) }, { mealTypes: [] }, { mealTypes: ['lunch', 'lunch'] }, { servings: 0 }, { servings: 21 }, { servings: 1.5 }, { items: [] }, { items: Array(31).fill(body.items[0]) }, { kcal: 10 }];
    for (const change of wrong) expect(saveOwnDishRequestSchema.safeParse({ ...body, ...change }).success, JSON.stringify(change).slice(0, 60)).toBe(false);
    for (const [amount, unit] of [[0, 'g'], [-1, 'g'], [10_001, 'g'], [101, 'cup']] as const) expect(ownDishItemSchema.safeParse({ foodId: id, amount, unit }).success).toBe(false);
  });
});
