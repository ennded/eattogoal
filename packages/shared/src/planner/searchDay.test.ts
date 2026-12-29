import { describe, expect, it } from 'vitest';
import type { FittedPortion } from './portion.js';
import { createRng } from './rng.js';
import { createDaySearch, proteinCeiling, type DayLimits, type SearchItem } from './searchDay.js';
import type { PlannerRecipe, ProteinSide, ProteinSource } from './types.js';

const portion = (kcal: number, protein: number, fat: number, costInr = 10): FittedPortion => ({ portion: 1, homeMeasure: '1 plate', kcal, protein, carbs: 0, fat, costInr });
const item = (id: string, fitted: FittedPortion, points = 0, source: ProteinSource = 'other', soya = false): SearchItem => ({ recipe: { id } as PlannerRecipe, fitted, points, source, soya });
const side = (id: string, kcal: number, protein: number, fat: number) => ({ id, nutrition: { kcal, protein, carbs: 0, fat }, costPerServing: 5 }) as ProteinSide;
const sideNumbers = (s: ProteinSide) => portion(s.nutrition.kcal, s.nutrition.protein, s.nutrition.fat, s.costPerServing);
// With points for protein, and 1 main meal with soya at most: the search must still find the very best day.
const OPTIONS = { sameSourcePoints: -6, sidePoints: -4, maxSides: 2, extraProteinPoints: -0.3, maxSoyaMains: 1 };
const soyaMains = (items: SearchItem[]) => items.filter((x) => x.soya && !x.recipe.id.startsWith('s')).length;
const LIMITS: DayLimits = { minKcal: 1800, maxKcal: 2200, minProtein: 95, minFatShare: 0.2, maxFatShare: 0.3, maxCostInr: 100 };

type Slots = Record<'breakfast' | 'lunch' | 'snack' | 'dinner', SearchItem[]>;

/** Random small slots. Lunch and dinner share recipe ids, so "not twice in one day" is tested too. */
function randomSlots(seed: number): { slots: Slots; sides: ProteinSide[] } {
  const rng = createRng(seed);
  const items = (prefix: string, kcal: number) =>
    Array.from({ length: 5 }, (_, i) => {
      const size = kcal * (0.7 + rng() * 0.6);
      return item(`${prefix}${i}`, portion(Math.round(size), Math.round(size * (0.03 + rng() * 0.03)), Math.round((size * (0.15 + rng() * 0.3)) / 9), Math.round(5 + rng() * 35)), rng() * 20, rng() < 0.5 ? 'dal' : 'other', i % 2 === 0);
    });
  return { slots: { breakfast: items('b', 500), lunch: items('m', 700), snack: items('s', 200), dinner: items('m', 600) }, sides: [side('curd', 90, 5, 5), side('milk', 146, 8, 8), side('egg', 143, 13, 9)] };
}

/** The slow and simple way: look at every day. */
function bruteForce({ slots, sides }: ReturnType<typeof randomSlots>, limits: DayLimits) {
  const sets = [[], ...sides.map((s) => [s]), ...sides.flatMap((a, i) => sides.slice(i + 1).map((b) => [a, b]))];
  let points = -Infinity;
  let protein = -Infinity;
  for (const b of slots.breakfast) for (const l of slots.lunch) for (const s of slots.snack) for (const d of slots.dinner) for (const set of sets) {
    const items = [b, l, s, d];
    if (new Set(items.map((x) => x.recipe.id)).size < 4 || soyaMains(items) > OPTIONS.maxSoyaMains) continue;
    const all = [...items.map((x) => x.fitted), ...set.map(sideNumbers)];
    const sum = (pick: (f: FittedPortion) => number) => all.reduce((t, f) => t + pick(f), 0);
    const kcal = sum((f) => f.kcal);
    const fat = (sum((f) => f.fat) * 9) / kcal;
    if (kcal < limits.minKcal || kcal > limits.maxKcal || fat < limits.minFatShare || fat > limits.maxFatShare || sum((f) => f.costInr) > limits.maxCostInr) continue;
    protein = Math.max(protein, sum((f) => f.protein));
    if (sum((f) => f.protein) < limits.minProtein) continue;
    const dal = items.filter((x) => x.source === 'dal').length;
    points = Math.max(points, items.reduce((t, x) => t + x.points, 0) + set.length * OPTIONS.sidePoints + ((dal * (dal - 1)) / 2) * OPTIONS.sameSourcePoints + (sum((f) => f.protein) - limits.minProtein) * OPTIONS.extraProteinPoints);
  }
  return { points, protein };
}

describe('createDaySearch', () => {
  it('finds the same best day and the same most protein as looking at every day', () => {
    let found = 0;
    let none = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const random = randomSlots(seed);
      const limits = { ...LIMITS, minProtein: 85 + (seed % 4) * 12 };
      const expected = bruteForce(random, limits);
      const search = createDaySearch(random.slots, random.sides, sideNumbers, OPTIONS);
      const result = search.find(limits);
      expect(search.mostProtein(limits) ?? -Infinity).toBeCloseTo(expected.protein, 6);
      if (!result) {
        none += 1;
        expect(expected.points).toBe(-Infinity);
        continue;
      }
      found += 1;
      const dal = result.items.filter((x) => x.source === 'dal').length;
      const protein = [...result.items.map((x) => x.fitted), ...result.sides.map(sideNumbers)].reduce((t, f) => t + f.protein, 0);
      const points = result.items.reduce((t, x) => t + x.points, 0) + result.sides.length * OPTIONS.sidePoints + ((dal * (dal - 1)) / 2) * OPTIONS.sameSourcePoints + (protein - limits.minProtein) * OPTIONS.extraProteinPoints;
      expect(soyaMains(result.items)).toBeLessThanOrEqual(1);
      expect(points).toBeCloseTo(expected.points, 6);
    }
    expect(found).toBeGreaterThan(5);
    expect(none).toBeGreaterThan(0);
  });

  it('proteinCeiling is never below what is possible', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const random = randomSlots(seed);
      expect(proteinCeiling(Object.values(random.slots), random.sides.map(sideNumbers), 2, LIMITS)).toBeGreaterThanOrEqual(bruteForce(random, LIMITS).protein - 1e-6);
    }
  });

  it('of two equally good days, the one with more protein is chosen, and then the first in the list', () => {
    const options = { ...OPTIONS, extraProteinPoints: 0 };
    const pick = (dinner: SearchItem[]) =>
      createDaySearch({ breakfast: [item('b', portion(500, 25, 14))], lunch: [item('l', portion(700, 35, 19))], snack: [item('s', portion(200, 10, 6))], dinner }, [], sideNumbers, options)
        .find({ ...LIMITS, minProtein: 90 })?.items.at(-1)?.recipe.id;
    const [low, high, same] = [item('low', portion(600, 30, 17), 5), item('high', portion(600, 36, 17), 5), item('same', portion(600, 36, 17), 5)];
    expect(pick([low, high, same])).toBe('high');
    expect(pick([same, low, high])).toBe('same');
  });

  it('a treat slot is left out', () => {
    const search = createDaySearch({ breakfast: [item('b', portion(900, 45, 25))], lunch: [item('l', portion(1000, 55, 28))], snack: undefined, dinner: undefined }, [], sideNumbers, OPTIONS);
    expect(search.find(LIMITS)?.items.map((x) => x.recipe.id)).toEqual(['b', 'l']);
  });
});
