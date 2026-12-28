import { describe, expect, it } from 'vitest';
import { parseIngredient, parseServings, type FoodWeight } from './amounts.js';

// Mock weights: round numbers, so the sums are easy to follow.
const WEIGHTS: FoodWeight[] = [
  { food: 'Onion', names: ['onion', 'onions'], grams: { cup: 160, small: 60, medium: 100, large: 150 } },
  { food: 'Potato', names: ['potato', 'potatoes'], grams: { small: 170 }, alwaysSize: 'small' },
  { food: 'Tomato', names: ['tomato'], grams: { medium: 120 } },
  { food: 'Curd', names: ['curd'], grams: { cup: 240 } },
  { food: 'Plain Oil', names: ['oil'], grams: { tsp: 4, tbsp: 12 } },
  { food: 'Sesame Oil', names: ['sesame oil'], grams: { tbsp: 13 } },
  { food: 'Ghee', names: ['ghee'], grams: { tbsp: 15 } },
  { food: 'Butter', names: ['butter'], grams: { tbsp: 14 } },
  { food: 'Coconut', names: ['fresh coconut'], grams: { cup: 80 } },
  { food: 'Coconut Milk', names: ['coconut milk'], grams: { cup: 236.6 } },
  { food: 'Ginger', names: ['ginger'], grams: { tsp: 2 }, estimates: { inch: 6 } },
  { food: 'Brinjal', names: ['brinjal', 'brinjals'], grams: { cup: 82 }, estimates: { small: 60, large: 350 } },
  { food: 'Ginger', names: ['ginger-garlic paste'], grams: {}, estimates: { tbsp: 15 }, splitInto: ['Ginger', 'Garlic'] },
  { food: 'Sev', names: ['sev'], grams: {}, leaveOut: true },
  { food: 'Kulith', names: ['kulith flour'], grams: {}, estimates: { cup: 90 }, waiting: 'no nutrition data' },
];
const grams = (text: string) => {
  const parsed = parseIngredient(text, WEIGHTS);
  if (parsed.kind !== 'amount') throw new Error(`${text}: ${JSON.stringify(parsed)}`);
  return { food: parsed.amounts[0]!.food, grams: Math.round(parsed.amounts[0]!.grams * 100) / 100 };
};

describe('parseIngredient', () => {
  it.each([
    ['onion 250 g', 'Onion', 250],
    ['onion 1.5 kg', 'Onion', 1500],
    ['onions 2 cups', 'Onion', 320],
    ['onions 2 tbsp', 'Onion', 20], // from the cup
    ['onion 1 medium', 'Onion', 100],
    ['onion 1 small-medium', 'Onion', 80],
    ['onion 2', 'Onion', 200], // no size: medium
    ['large onion 1', 'Onion', 150],
    ['small onions 250 g', 'Onion', 250],
    ['oil 2 tbsp + 1-2 tsp', 'Plain Oil', 30],
    ['ginger 1 tbsp', 'Ginger', 6], // from the tsp
    ['coconut milk 100 ml', 'Coconut Milk', 100],
  ])('%s', (text, food, expected) => expect(grams(text)).toEqual({ food, grams: expected }));

  it('takes the middle of a range', () => {
    expect(grams('oil 3-4 tbsp').grams).toBe(42);
    expect(grams('onion 200-250 g').grams).toBe(225);
  });

  it('uses the grams in brackets when the source gives them', () => {
    expect(grams('onions 1.5 cups (180 g)').grams).toBe(180);
  });

  it('always uses the small size for potato', () => {
    for (const text of ['potatoes 2', 'potato 2 large', 'potato 2 small', 'potatoes 2 medium-large']) expect(grams(text)).toEqual({ food: 'Potato', grams: 340 });
  });

  it('uses oil when the source says oil or ghee or butter', () => {
    expect(grams('ghee or oil 1 tbsp')).toEqual({ food: 'Plain Oil', grams: 12 });
    expect(grams('oil, ghee or butter 2 tbsp')).toEqual({ food: 'Plain Oil', grams: 24 });
    expect(grams('ghee 2 tbsp or oil 1 tbsp')).toEqual({ food: 'Plain Oil', grams: 12 });
    expect(grams('sesame oil 2 tbsp (any oil works)').food).toBe('Plain Oil');
    expect(grams('sesame oil 2 tbsp').food).toBe('Sesame Oil');
    expect(grams('ghee 1 tbsp').food).toBe('Ghee');
  });

  it('uses the first food of any other choice', () => {
    expect(grams('tomato 1 or curd 2 tbsp')).toEqual({ food: 'Tomato', grams: 120 });
    expect(grams('curd 0.25 cup (or 12 cashews)')).toEqual({ food: 'Curd', grams: 60 });
  });

  it('keeps optional food out of the numbers', () => {
    expect(parseIngredient('curd 1 cup (optional)', WEIGHTS)).toEqual({ kind: 'optional', text: 'curd 1 cup (optional)', food: 'Curd' });
    expect(parseIngredient('fresh coconut to garnish', WEIGHTS)).toMatchObject({ kind: 'optional', food: 'Coconut' });
    expect(parseIngredient('saffron (optional)', WEIGHTS)).toEqual({ kind: 'optional', text: 'saffron (optional)' });
    expect(grams('oil 1 tbsp + 1 tbsp (optional tempering)').grams).toBe(24);
  });

  it('never guesses: an unknown weight, food or amount is a problem', () => {
    expect(parseIngredient('curd 1 bunch', WEIGHTS)).toEqual({ kind: 'problem', problem: { text: 'curd 1 bunch', food: 'Curd', unit: 'bunch', reason: 'no weight for "bunch"' } });
    expect(parseIngredient('ginger 1 bunch', WEIGHTS)).toMatchObject({ kind: 'problem', problem: { reason: 'no weight for "bunch"' } });
    expect(parseIngredient('curd 1 small-huge', WEIGHTS).kind).toBe('problem');
    expect(parseIngredient('mystery leaf 1 cup', WEIGHTS)).toMatchObject({ kind: 'problem', problem: { reason: 'food is not in the weight table' } });
    expect(parseIngredient('curd', WEIGHTS)).toMatchObject({ problem: { reason: 'no amount' } });
    expect(parseIngredient('curd 1 cup + some', WEIGHTS)).toMatchObject({ problem: { reason: 'amount is not clear' } });
    expect(parseIngredient('onion 100 ml', [{ food: 'Onion', names: ['onion'], grams: {} }]).kind).toBe('problem');
  });

  it('says when the weight is a kitchen estimate', () => {
    expect(parseIngredient('ginger 2 inch', WEIGHTS)).toEqual({ kind: 'amount', amounts: [{ food: 'Ginger', grams: 12, estimate: '1 inch ginger = 6 g' }] });
    expect(parseIngredient('large brinjal 1', WEIGHTS)).toMatchObject({ amounts: [{ grams: 350, estimate: '1 large brinjal = 350 g' }] });
    expect(parseIngredient('ginger 2 tsp', WEIGHTS)).toEqual({ kind: 'amount', amounts: [{ food: 'Ginger', grams: 4 }] });
  });

  it('shares the weight of a paste between its foods', () => {
    const estimate = '1 tbsp ginger-garlic paste = 15 g';
    expect(parseIngredient('ginger-garlic paste 2 tbsp', WEIGHTS)).toEqual({ kind: 'amount', amounts: [{ food: 'Ginger', grams: 15, estimate }, { food: 'Garlic', grams: 15, estimate }] });
  });

  it('knows what is left out, and which food has no data yet', () => {
    expect(parseIngredient('sev 1 cup', WEIGHTS)).toEqual({ kind: 'leftOut', text: 'sev 1 cup' });
    expect(parseIngredient('kulith flour 1 cup', WEIGHTS)).toEqual({ kind: 'problem', problem: { text: 'kulith flour 1 cup', food: 'Kulith', reason: 'no nutrition data', waiting: true } });
  });
});

describe('parseServings', () => {
  it.each([['4', 4], ['4-5', 4.5], ['6-8', 7], ['8 bhakri', 4], ['14 pesarattu', 14 / 3], ['not given', null], ['16 dosas', null], ['0', null]] as const)('%s', (text, expected) =>
    expect(parseServings(text, { bhakri: 2, pesarattu: 3 })).toBe(expected),
  );
});
