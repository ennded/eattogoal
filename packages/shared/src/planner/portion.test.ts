import { describe, expect, it } from 'vitest';
import { fitPortion, formatQuantity, portionAt, portionOptions, MAX_PORTION, MIN_PORTION } from './portion.js';
import type { PlannerRecipe } from './types.js';

function recipe(overrides: Partial<PlannerRecipe> = {}): PlannerRecipe {
  return {
    id: 'r1',
    name: 'Test dish',
    ingredients: [],
    mealTypes: ['lunch'],
    regions: [],
    styles: [],
    tags: [],
    status: 'approved',
    dietType: 'veg',
    jainSafe: true,
    allergens: [],
    costPerServing: 40,
    nutrition: { kcal: 400, protein: 20, carbs: 50, fat: 10, fibre: 5 },
    ...overrides,
  };
}

describe('formatQuantity', () => {
  it.each([
    [1, '1'],
    [3, '3'],
    [0.5, '½'],
    [1.5, '1½'],
    [2.5, '2½'],
    [1.25, '1¼'],
    [0.75, '¾'],
    [4 / 3, '1⅓'],
    [2 / 3, '⅔'],
    [1.1, '1.1'],
  ])('%s shows as %s', (n, text) => {
    expect(formatQuantity(n)).toBe(text);
  });
});

describe('fitPortion: rotis (whole numbers only)', () => {
  const rotis = recipe({ serving: { unit: 'roti', quantity: 2 }, nutrition: { kcal: 200, protein: 8, carbs: 40, fat: 2, fibre: 4 } });
  it('gives 3 rotis for a big target (portion 1.5)', () => {
    const fit = fitPortion(rotis, 300);
    expect(fit.homeMeasure).toBe('3 rotis');
    expect(fit.portion).toBe(1.5);
    expect(fit.kcal).toBe(300);
  });
  it('gives 2 rotis when the target matches one serving', () => {
    expect(fitPortion(rotis, 200).homeMeasure).toBe('2 rotis');
  });
  it('never goes below 0.75 of a serving: a tiny target still gives 2 rotis (1.5 is not a whole roti)', () => {
    const fit = fitPortion(rotis, 50);
    expect(fit.portion).toBeGreaterThanOrEqual(MIN_PORTION);
    expect(fit.homeMeasure).toBe('2 rotis');
  });
  it('never goes above 1.5 of a serving', () => {
    expect(fitPortion(rotis, 5000).portion).toBe(MAX_PORTION);
  });
  it('uses whole rotis only', () => {
    for (const target of [120, 170, 230, 260, 290]) {
      const quantity = fitPortion(rotis, target).portion * 2;
      expect(Number.isInteger(Math.round(quantity * 1000) / 1000)).toBe(true);
    }
  });
});

describe('fitPortion: katori, glass, plate (halves)', () => {
  it('katori: 1½ katori for a bigger target', () => {
    const dal = recipe({ serving: { unit: 'katori', quantity: 1 } });
    const fit = fitPortion(dal, 560);
    expect(fit.homeMeasure).toBe('1½ katori');
    expect(fit.portion).toBe(1.5);
  });
  it('katori: 1 katori when the target is close to one serving', () => {
    expect(fitPortion(recipe({ serving: { unit: 'katori', quantity: 1 } }), 380).homeMeasure).toBe('1 katori');
  });
  it('glass: plural for 1½', () => {
    expect(fitPortion(recipe({ serving: { unit: 'glass', quantity: 1 } }), 600).homeMeasure).toBe('1½ glasses');
  });
  it('plate: plural for 2 plates when the serving is 1½ plate', () => {
    const plate = recipe({ serving: { unit: 'plate', quantity: 1.5 } });
    expect(fitPortion(plate, 520).homeMeasure).toBe('2 plates');
  });
  it('any other unit moves in halves (bowl)', () => {
    expect(fitPortion(recipe({ serving: { unit: 'bowl', quantity: 1 } }), 590).homeMeasure).toBe('1½ bowl');
  });
});

describe('fitPortion: pieces (whole numbers)', () => {
  const idli = recipe({ serving: { unit: 'piece', quantity: 3 }, nutrition: { kcal: 180, protein: 6, carbs: 36, fat: 1, fibre: 2 } });
  it('uses whole pieces', () => {
    expect(fitPortion(idli, 230).homeMeasure).toBe('4 pieces');
    expect(fitPortion(idli, 180).homeMeasure).toBe('3 pieces');
  });
  it('a single piece is not plural', () => {
    expect(fitPortion(recipe({ serving: { unit: 'piece', quantity: 1 } }), 400).homeMeasure).toBe('1 piece');
  });
  it('a very small serving that cannot move in whole steps keeps the clamped portion', () => {
    const half = recipe({ serving: { unit: 'piece', quantity: 0.5 } });
    const fit = fitPortion(half, 400);
    expect(fit.portion).toBe(1);
    expect(fit.homeMeasure).toBe('½ piece');
  });
});

describe('fitPortion: other cases', () => {
  it('works without a serving measure (counts as 1 serving, halves)', () => {
    const fit = fitPortion(recipe(), 600);
    expect(fit.portion).toBe(1.5);
    expect(fit.homeMeasure).toBe('1½ serving');
  });
  it('treats a serving quantity of 0 as 1', () => {
    expect(fitPortion(recipe({ serving: { unit: 'katori', quantity: 0 } }), 400).homeMeasure).toBe('1 katori');
  });
  it('a recipe with 0 kcal gets portion 1', () => {
    const fit = fitPortion(recipe({ nutrition: { kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 } }), 500);
    expect(fit.portion).toBe(1);
    expect(fit.kcal).toBe(0);
  });
  it('computes every number from the recipe and the portion', () => {
    const fit = fitPortion(recipe({ serving: { unit: 'katori', quantity: 1 } }), 600); // portion 1.5
    expect(fit).toMatchObject({ portion: 1.5, kcal: 600, protein: 30, carbs: 75, fat: 15, costInr: 60 });
  });
  it('misses the target by at most half a step (a step of 0.5 katori is 200 kcal here)', () => {
    for (const target of [320, 380, 460, 500, 540, 580]) {
      const fit = fitPortion(recipe({ serving: { unit: 'katori', quantity: 1 } }), target);
      expect(Math.abs(fit.kcal - target)).toBeLessThanOrEqual(100);
    }
  });
  it('does not change plural for an unknown unit with several words', () => {
    expect(fitPortion(recipe({ serving: { unit: 'small bowl', quantity: 1 } }), 600).homeMeasure).toBe('1½ small bowl');
  });
  it('plural only touches the last word (small roti)', () => {
    const r = recipe({ serving: { unit: 'small roti', quantity: 2 }, nutrition: { kcal: 200, protein: 6, carbs: 36, fat: 2, fibre: 3 } });
    expect(fitPortion(r, 300).homeMeasure).toBe('3 small rotis');
  });
  it('leaves a multi-word unit alone when the matching word is not the last (roti piece)', () => {
    const r = recipe({ serving: { unit: 'roti piece', quantity: 2 } });
    expect(fitPortion(r, 600).homeMeasure).toBe('3 roti piece');
  });
});

describe('portionOptions: portions that look normal at home', () => {
  const foods = { atta: { name: 'Wheat Flour (Atta)', proteinPer100g: 12 }, egg: { name: 'Egg', proteinPer100g: 13 }, rice: { name: 'Rice', proteinPer100g: 7 } };
  const measures = (r: PlannerRecipe) => portionOptions(r, foods).map((o) => o.homeMeasure);
  const plate = { unit: 'plate', quantity: 1 };

  it('a rice plate moves in quarters', () => {
    expect(measures(recipe({ name: 'Dal Tadka with Rice', serving: plate, ingredients: [{ foodId: 'rice', rawGrams: 70 }] }))).toEqual(['¾ plate', '1 plate', '1¼ plates', '1½ plates']);
  });
  it('rotis on a plate stay whole (90 g flour = 3 rotis)', () => {
    expect(measures(recipe({ name: 'Dal Tadka with Roti', serving: plate, ingredients: [{ foodId: 'atta', rawGrams: 90 }] }))).toEqual(['⅔ plate (2 rotis)', '1 plate (3 rotis)', '1⅓ plates (4 rotis)']);
  });
  it('eggs and rotis on one plate are both whole', () => {
    const bhurji = recipe({ name: 'Egg Bhurji with Roti', serving: plate, ingredients: [{ foodId: 'egg', rawGrams: 100 }, { foodId: 'atta', rawGrams: 60 }] });
    expect(measures(bhurji)).toEqual(['1 plate (2 rotis, 2 eggs)', '1½ plates (3 rotis, 3 eggs)']);
  });
  it('one egg cannot be split', () => {
    expect(measures(recipe({ name: 'Egg and Banana', serving: plate, ingredients: [{ foodId: 'egg', rawGrams: 50 }] }))).toEqual(['1 plate (1 egg)']);
  });
  it('flour in a halwa is not a roti', () => {
    expect(measures(recipe({ name: 'Atta Halwa', serving: { unit: 'katori', quantity: 1 }, ingredients: [{ foodId: 'atta', rawGrams: 50 }] }))).toContain('1¼ katori');
  });
  it('two servings only for a katori of dal or sabzi, or a single roti roll', () => {
    const katori = { unit: 'katori', quantity: 1 };
    const largest = (r: PlannerRecipe) => Math.max(...portionOptions(r, foods).map((o) => o.portion));
    expect(largest(recipe({ serving: katori, tags: ['dal'] }))).toBe(2);
    expect(largest(recipe({ serving: katori, tags: ['sabzi'] }))).toBe(2);
    expect(largest(recipe({ serving: { unit: 'roti', quantity: 1 } }))).toBe(2);
    expect(largest(recipe({ serving: katori, tags: ['paneer'] }))).toBe(1.5);
    expect(largest(recipe({ serving: plate, tags: ['dal'] }))).toBe(1.5);
    expect(largest(recipe({ serving: { unit: 'roti', quantity: 2 } }))).toBe(1.5);
  });
  it('the numbers come from the stored portion, also for thirds', () => {
    const roti = recipe({ name: 'Dal with Roti', serving: plate, ingredients: [{ foodId: 'atta', rawGrams: 90 }], nutrition: { kcal: 6000, protein: 20, carbs: 50, fat: 10, fibre: 5 } });
    const third = portionOptions(roti, foods)[2]!;
    expect(third.portion).toBe(1.333);
    expect(third.kcal).toBe(Math.round(6000 * third.portion));
    expect(portionAt(roti, third.portion, foods)).toEqual(third);
  });
  it('portionAt still reads a stored portion that is no longer offered', () => {
    const roti = recipe({ name: 'Dal with Roti', serving: plate, ingredients: [{ foodId: 'atta', rawGrams: 90 }] });
    expect(portionAt(roti, 1.5, foods)).toMatchObject({ portion: 1.5, kcal: 600 });
  });
});
