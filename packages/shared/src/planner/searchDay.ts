import type { FittedPortion } from './portion.js';
import type { PlannerRecipe, ProteinSide, ProteinSource } from './types.js';

/** One recipe in one portion for one slot. */
export interface SearchItem {
  recipe: PlannerRecipe;
  fitted: FittedPortion;
  /** Higher is better: the dish score, minus points when the portion is far from the slot's calories. */
  points: number;
  source: ProteinSource;
  /** The dish has soya or tofu. */
  soya?: boolean;
}

export interface DayLimits {
  minKcal: number;
  maxKcal: number;
  minProtein: number;
  /** Share of the calories that may come from fat, 0 to 1. */
  minFatShare: number;
  maxFatShare: number;
  maxCostInr: number;
}

export interface SearchOptions {
  /** Points (below 0) for each pair of meals with the same main protein source. */
  sameSourcePoints: number;
  /** Points (below 0) for each protein side. */
  sidePoints: number;
  maxSides: number;
  /** Points (below 0) for each gram of protein above `minProtein`, so high-protein dishes are kept for the days that need them. */
  extraProteinPoints: number;
  /** Most main meals (breakfast, lunch, dinner) with soya or tofu. Left out: no limit. */
  maxSoyaMains?: number;
  /** True when this side may not be eaten with this snack. Sides are part of the snack. */
  sideClashes?: (side: ProteinSide, snack: SearchItem) => boolean;
}

export interface SearchResult {
  items: SearchItem[];
  sides: ProteinSide[];
}

export interface DaySearch {
  /** The best day inside the limits. null: there is none in the given lists. */
  find(limits: DayLimits): SearchResult | null;
  /** The most protein a day can have inside the other limits. null: no day is inside them. */
  mostProtein(limits: Omit<DayLimits, 'minProtein'>): number | null;
}

/** Breakfast and snack together, and their numbers added up. */
interface Combo {
  first: SearchItem | null;
  second: SearchItem | null;
  kcal: number;
  protein: number;
  fat: number;
  cost: number;
  /** The dish points, plus the points for all protein of the combo. Protein counts per gram, so this can be added up per half. */
  points: number;
  /** Main meals with soya. */
  soyaMains: number;
}

/**
 * Lunch and dinner together. There are often more than 100,000 pairs, so this is one list per number and not one object
 * per pair. Pairs with nearly the same calories stand next to each other (a group), in the order they were made.
 */
interface Mains {
  size: number;
  kcal: Float64Array;
  protein: Float64Array;
  fat: Float64Array;
  cost: Float64Array;
  points: Float64Array;
  soyaMains: Uint8Array;
  /** Place of the dish in the lunch list and in the dinner list. */
  first: Uint32Array;
  second: Uint32Array;
  groups: Map<number, Group>;
  /** The most points and the most protein of all pairs. */
  mostPoints: number;
  mostProtein: number;
}

/** The pairs from `start` up to `end`. */
interface Group {
  start: number;
  end: number;
  mostProtein: number;
  bounds?: Bounds;
}

/**
 * What pairs can give at best, by protein: `[grams]` counts only the pairs with at least that many whole grams.
 * A group that cannot win is skipped with these, without looking inside. They can be too hopeful, never too strict.
 */
interface Bounds {
  mostPoints: Float64Array;
  leastCost: Float64Array;
  /** See `fatOver`. */
  leastFatOver: Float64Array;
}

const GROUP_KCAL = 25;
/** Sums of rounded numbers can be off by a tiny bit. */
const EPSILON = 1e-6;
const groupOf = (kcal: number) => Math.floor(kcal / GROUP_KCAL);
/** Calories from fat above the allowed share. Added up over a day it must not be above 0. */
const fatOver = (fat: number, kcal: number, maxFatShare: number) => fat * 9 - maxFatShare * kcal;
/** The place in `Bounds` for this much protein. */
const gramsOf = (protein: number) => Math.max(0, Math.floor(protein));

function boundsOf(mains: Mains, start: number, end: number, mostProtein: number, maxFatShare: number): Bounds {
  const size = gramsOf(mostProtein) + 1;
  const mostPoints = new Float64Array(size).fill(-Infinity);
  const leastCost = new Float64Array(size).fill(Infinity);
  const leastFatOver = new Float64Array(size).fill(Infinity);
  for (let i = start; i < end; i++) {
    const at = gramsOf(mains.protein[i]!);
    const over = fatOver(mains.fat[i]!, mains.kcal[i]!, maxFatShare);
    if (mains.points[i]! > mostPoints[at]!) mostPoints[at] = mains.points[i]!;
    if (mains.cost[i]! < leastCost[at]!) leastCost[at] = mains.cost[i]!;
    if (over < leastFatOver[at]!) leastFatOver[at] = over;
  }
  for (let at = size - 2; at >= 0; at--) {
    mostPoints[at] = Math.max(mostPoints[at]!, mostPoints[at + 1]!);
    leastCost[at] = Math.min(leastCost[at]!, leastCost[at + 1]!);
    leastFatOver[at] = Math.min(leastFatOver[at]!, leastFatOver[at + 1]!);
  }
  return { mostPoints, leastCost, leastFatOver };
}

function sameSourcePairs(items: SearchItem[]): number {
  let pairs = 0;
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) if (items[i]!.source !== 'other' && items[i]!.source === items[j]!.source) pairs += 1;
  }
  return pairs;
}

const itemsOf = (...items: (SearchItem | null)[]) => items.filter((x) => x !== null);

const NOTHING = { kcal: 0, protein: 0, fat: 0, costInr: 0 };

/** Every breakfast with every snack. undefined (a treat meal) counts as nothing. */
function lightCombos(breakfast: SearchItem[] | undefined, snack: SearchItem[] | undefined, maxSoyaMains: number, proteinPoints: number): Combo[] {
  const combos: Combo[] = [];
  for (const a of breakfast ?? [null]) {
    const x = a?.fitted ?? NOTHING;
    const soyaMains = a?.soya ? 1 : 0;
    if (soyaMains > maxSoyaMains) continue;
    for (const b of snack ?? [null]) {
      if (a && b && a.recipe.id === b.recipe.id) continue;
      const y = b?.fitted ?? NOTHING;
      combos.push({
        first: a,
        second: b,
        kcal: x.kcal + y.kcal,
        protein: x.protein + y.protein,
        fat: x.fat + y.fat,
        cost: x.costInr + y.costInr,
        points: (a?.points ?? 0) + (b?.points ?? 0) + (x.protein + y.protein) * proteinPoints,
        soyaMains,
      });
    }
  }
  return combos;
}

/** The numbers of a list of dishes, one list per number, so that the loops over all pairs stay fast. */
function numbersOf(items: (SearchItem | null)[], recipeNumbers: Map<string, number>) {
  const list = (pick: (item: SearchItem | null) => number) => Float64Array.from(items, pick);
  const fitted = (item: SearchItem | null) => item?.fitted ?? NOTHING;
  return {
    kcal: list((item) => fitted(item).kcal),
    protein: list((item) => fitted(item).protein),
    fat: list((item) => fitted(item).fat),
    cost: list((item) => fitted(item).costInr),
    points: list((item) => item?.points ?? 0),
    soya: list((item) => (item?.soya ? 1 : 0)),
    /** The same number for the same recipe. -1: a treat meal. */
    recipe: list((item) => {
      if (!item) return -1;
      const known = recipeNumbers.get(item.recipe.id) ?? recipeNumbers.size;
      recipeNumbers.set(item.recipe.id, known);
      return known;
    }),
  };
}

/** Every lunch with every dinner. This runs for most days of a week with high targets, so it is written for speed. */
function mainPairs(lunch: (SearchItem | null)[], dinner: (SearchItem | null)[], maxSoyaMains: number, proteinPoints: number): Mains {
  const recipeNumbers = new Map<string, number>();
  const x = numbersOf(lunch, recipeNumbers);
  const y = numbersOf(dinner, recipeNumbers);
  /** False: the pair may not be eaten on one day. */
  const allowed = (i: number, j: number) => x.soya[i]! + y.soya[j]! <= maxSoyaMains && (x.recipe[i]! < 0 || x.recipe[i] !== y.recipe[j]);

  // First count the pairs of each group, so that every pair can go straight to its place.
  const mostKcal = (list: Float64Array) => list.reduce((most, kcal) => Math.max(most, kcal), 0);
  const groupCount = groupOf(mostKcal(x.kcal) + mostKcal(y.kcal)) + 1;
  const counts = new Uint32Array(groupCount);
  let size = 0;
  for (let i = 0; i < lunch.length; i++) {
    for (let j = 0; j < dinner.length; j++) {
      if (!allowed(i, j)) continue;
      counts[groupOf(x.kcal[i]! + y.kcal[j]!)]! += 1;
      size += 1;
    }
  }
  /** Where the next pair of each group goes. */
  const next = new Uint32Array(groupCount);
  for (let key = 1; key < groupCount; key++) next[key] = next[key - 1]! + counts[key - 1]!;
  const groupProtein = new Float64Array(groupCount).fill(-Infinity);

  const [kcal, protein, fat, cost, points] = Array.from({ length: 5 }, () => new Float64Array(size)) as [Float64Array, Float64Array, Float64Array, Float64Array, Float64Array];
  const soyaMains = new Uint8Array(size);
  const first = new Uint32Array(size);
  const second = new Uint32Array(size);
  let mostPoints = -Infinity;
  let mostProtein = -Infinity;
  for (let i = 0; i < lunch.length; i++) {
    for (let j = 0; j < dinner.length; j++) {
      if (!allowed(i, j)) continue;
      const pairKcal = x.kcal[i]! + y.kcal[j]!;
      const pairProtein = x.protein[i]! + y.protein[j]!;
      const pairPoints = x.points[i]! + y.points[j]! + pairProtein * proteinPoints;
      const key = groupOf(pairKcal);
      const at = next[key]!;
      next[key] = at + 1;
      kcal[at] = pairKcal;
      protein[at] = pairProtein;
      fat[at] = x.fat[i]! + y.fat[j]!;
      cost[at] = x.cost[i]! + y.cost[j]!;
      points[at] = pairPoints;
      soyaMains[at] = x.soya[i]! + y.soya[j]!;
      first[at] = i;
      second[at] = j;
      if (pairProtein > groupProtein[key]!) groupProtein[key] = pairProtein;
      if (pairPoints > mostPoints) mostPoints = pairPoints;
      if (pairProtein > mostProtein) mostProtein = pairProtein;
    }
  }
  const groups = new Map<number, Group>();
  for (let key = 0; key < groupCount; key++) {
    if (counts[key]! > 0) groups.set(key, { start: next[key]! - counts[key]!, end: next[key]!, mostProtein: groupProtein[key]! });
  }
  return { size, groups, kcal, protein, fat, cost, points, soyaMains, first, second, mostPoints, mostProtein };
}

const sameRecipe = (x: SearchItem | null, y: SearchItem | null) => x !== null && y !== null && x.recipe.id === y.recipe.id;

/** Prices per kcal, and per kcal of fat above the limit, that `proteinCeiling` tries. */
const KCAL_PRICES = [0, 0.04, 0.08, 0.1, 0.12, 0.14, 0.16, 0.18, 0.2, 0.22];
const FAT_PRICES = [0, 0.02, 0.04, 0.06, 0.08, 0.12, 0.16];

/**
 * A quick upper limit for the protein of a day: no day in these lists can have more. It can be too high, never too low.
 * It lets each slot pick its own best item when calories and fat have a price. A day inside the limits never pays
 * more than `price x maxKcal` for them, so its protein cannot be above the best picks plus that amount.
 */
export function proteinCeiling(slots: SearchItem[][], sides: FittedPortion[], maxSides: number, limits: Pick<DayLimits, 'maxKcal' | 'maxFatShare'>): number {
  let lowest = Infinity;
  for (const kcalPrice of KCAL_PRICES) {
    for (const fatPrice of FAT_PRICES) {
      const worth = (f: FittedPortion) => f.protein - kcalPrice * f.kcal - fatPrice * (f.fat * 9 - limits.maxFatShare * f.kcal);
      let total = kcalPrice * limits.maxKcal;
      for (const items of slots) total += items.reduce((most, item) => Math.max(most, worth(item.fitted)), -Infinity);
      const helpful = sides.map(worth).filter((w) => w > 0).sort((a, b) => b - a).slice(0, maxSides);
      total += helpful.reduce((sum, w) => sum + w, 0);
      lowest = Math.min(lowest, total);
    }
  }
  return lowest;
}

/**
 * Finds the day with the most points inside ALL limits. It covers every recipe, portion and side it is given, so
 * null means that no such day exists. The slots are joined in two halves, and one half is grouped by calories, so
 * groups that cannot reach the limits, or cannot be better than the best day so far, are skipped without looking inside.
 *
 * `slots` holds the choices for breakfast, lunch, snack and dinner. undefined: that slot is a treat meal.
 * `sideNumbers` gives the rounded numbers of a side, the same ones the plan shows.
 */
export function createDaySearch(
  slots: { breakfast?: SearchItem[]; lunch?: SearchItem[]; snack?: SearchItem[]; dinner?: SearchItem[] },
  sides: ProteinSide[],
  sideNumbers: (side: ProteinSide) => FittedPortion,
  options: SearchOptions,
): DaySearch {
  const maxSoyaMains = options.maxSoyaMains ?? Infinity;

  let sideSets: ProteinSide[][] = [[]];
  for (const side of sides) sideSets = [...sideSets, ...sideSets.filter((set) => set.length < options.maxSides).map((set) => [...set, side])];
  const extras = sideSets.map((set) => {
    const numbers = set.map(sideNumbers);
    const sum = (pick: (f: FittedPortion) => number) => numbers.reduce((total, f) => total + pick(f), 0);
    const protein = sum((f) => f.protein);
    return { sides: set, points: set.length * options.sidePoints + protein * options.extraProteinPoints, kcal: sum((f) => f.kcal), protein, fat: sum((f) => f.fat), cost: sum((f) => f.costInr) };
  });
  type Extra = (typeof extras)[number];
  /** The side sets that may be eaten with the snack of this combo (always the second dish of the light half). */
  const extrasOfSnack = new Map<SearchItem, Extra[]>();
  const extrasFor = ({ second: snack }: Combo) => {
    const { sideClashes } = options;
    if (!snack || !sideClashes) return extras;
    let allowed = extrasOfSnack.get(snack);
    if (!allowed) extrasOfSnack.set(snack, (allowed = extras.filter((extra) => !extra.sides.some((side) => sideClashes(side, snack)))));
    return allowed;
  };
  const sideProtein = Math.max(...extras.map((extra) => extra.protein));

  const light = lightCombos(slots.breakfast, slots.snack, maxSoyaMains, options.extraProteinPoints);
  const lunch = slots.lunch ?? [null];
  const dinner = slots.dinner ?? [null];
  const mains = mainPairs(lunch, dinner, maxSoyaMains, options.extraProteinPoints);

  // The bounds belong to one fat limit. It is the same in every call for a day, so they are made once.
  let boundsShare: number | undefined;
  let mainBounds: Bounds | undefined;
  const useFatLimit = (maxFatShare: number): Bounds => {
    if (mainBounds && boundsShare === maxFatShare) return mainBounds;
    boundsShare = maxFatShare;
    for (const group of mains.groups.values()) group.bounds = undefined;
    return (mainBounds = boundsOf(mains, 0, mains.size, mains.mostProtein, maxFatShare));
  };
  const groupBounds = (group: Group) => (group.bounds ??= boundsOf(mains, group.start, group.end, group.mostProtein, boundsShare!));

  /** The day of this breakfast, snack, sides and pair of main meals is inside all limits. Protein is checked by the caller. */
  const fits = (a: Combo, extra: Extra, i: number, limits: Omit<DayLimits, 'minProtein'>) => {
    const kcal = a.kcal + extra.kcal + mains.kcal[i]!;
    if (a.soyaMains + mains.soyaMains[i]! > maxSoyaMains) return false;
    if (kcal < limits.minKcal || kcal > limits.maxKcal || a.cost + extra.cost + mains.cost[i]! > limits.maxCostInr) return false;
    const fatShare = ((a.fat + extra.fat + mains.fat[i]!) * 9) / kcal;
    if (fatShare < limits.minFatShare || fatShare > limits.maxFatShare) return false;
    const first = lunch[mains.first[i]!]!;
    const second = dinner[mains.second[i]!]!;
    return !(sameRecipe(a.first, first) || sameRecipe(a.first, second) || sameRecipe(a.second, first) || sameRecipe(a.second, second));
  };
  /** Runs `look` for the groups that can reach the calories together with this much, lowest calories first. */
  const eachReachable = (kcal: number, limits: Omit<DayLimits, 'minProtein'>, look: (group: Group) => void) => {
    const last = groupOf(limits.maxKcal - kcal);
    for (let key = groupOf(Math.max(0, limits.minKcal - kcal)); key <= last; key++) {
      const group = mains.groups.get(key);
      if (group) look(group);
    }
  };
  /** Which of two pairs with equally good days is chosen. The same input must always give the same day. */
  const comesBefore = (i: number, j: number, group: Group, proteinLeft: number) => {
    let enough = 0;
    for (let k = group.start; k < group.end; k++) if (mains.protein[k]! >= proteinLeft) enough += 1;
    const few = enough * 4 < group.end - group.start;
    if (!few && mains.points[i] !== mains.points[j]) return mains.points[i]! > mains.points[j]!;
    return mains.protein[i] === mains.protein[j] ? i < j : mains.protein[i]! > mains.protein[j]!;
  };

  return {
    mostProtein(limits) {
      if (mains.size === 0) return null;
      const all = useFatLimit(limits.maxFatShare);
      let most = -Infinity;
      for (const a of [...light].sort((x, y) => y.protein - x.protein)) {
        if (a.protein + sideProtein + mains.mostProtein <= most) break; // nothing after this has more
        for (const extra of extrasFor(a)) {
          const protein = a.protein + extra.protein;
          if (protein + mains.mostProtein <= most) continue;
          const fatRoom = EPSILON - fatOver(a.fat + extra.fat, a.kcal + extra.kcal, limits.maxFatShare);
          const costRoom = limits.maxCostInr + EPSILON - a.cost - extra.cost;
          const cannotWin = (bounds: Bounds) => {
            const at = gramsOf(most - protein - EPSILON);
            return at >= bounds.leastCost.length || bounds.leastFatOver[at]! > fatRoom || bounds.leastCost[at]! > costRoom;
          };
          if (cannotWin(all)) continue;
          eachReachable(a.kcal + extra.kcal, limits, (group) => {
            if (protein + group.mostProtein <= most || cannotWin(groupBounds(group))) return;
            for (let i = group.start; i < group.end; i++) {
              if (protein + mains.protein[i]! > most && fits(a, extra, i, limits)) most = protein + mains.protein[i]!;
            }
          });
        }
      }
      return most === -Infinity ? null : most;
    },
    find(limits) {
      if (mains.size === 0) return null;
      const all = useFatLimit(limits.maxFatShare);
      const needed = limits.minProtein - EPSILON;
      const leastSideFatOver = Math.min(...extras.map((extra) => fatOver(extra.fat, extra.kcal, limits.maxFatShare)));
      /** False: no main meals and sides can bring this breakfast and snack inside the limits. */
      const mayFit = (a: Combo) => {
        const at = gramsOf(needed - a.protein - sideProtein);
        return at < all.leastCost.length && all.leastCost[at]! <= limits.maxCostInr + EPSILON - a.cost && all.leastFatOver[at]! <= EPSILON - fatOver(a.fat, a.kcal, limits.maxFatShare) - leastSideFatOver;
      };
      let best: { light: Combo; extra: Extra; main: number } | null = null;
      let bestPoints = -Infinity;
      for (const a of light.filter(mayFit).sort((x, y) => y.points - x.points || y.protein - x.protein)) {
        if (a.points + mains.mostPoints <= bestPoints) break; // nothing after this is better
        for (const extra of extrasFor(a)) {
          const proteinLeft = needed - a.protein - extra.protein;
          const halfPoints = a.points + extra.points;
          if (mains.mostProtein < proteinLeft || halfPoints + mains.mostPoints <= bestPoints) continue;
          const at = gramsOf(proteinLeft);
          const fatRoom = EPSILON - fatOver(a.fat + extra.fat, a.kcal + extra.kcal, limits.maxFatShare);
          const costRoom = limits.maxCostInr + EPSILON - a.cost - extra.cost;
          const cannotWin = (bounds: Bounds) =>
            at >= bounds.mostPoints.length || halfPoints + bounds.mostPoints[at]! <= bestPoints || bounds.leastFatOver[at]! > fatRoom || bounds.leastCost[at]! > costRoom;
          if (cannotWin(all)) continue;
          eachReachable(a.kcal + extra.kcal, limits, (group) => {
            if (group.mostProtein < proteinLeft || cannotWin(groupBounds(group))) return;
            let bestHere = -1; // the best pair of this group, once it has the best day so far
            for (let i = group.start; i < group.end; i++) {
              const points = halfPoints + mains.points[i]!;
              if (points < bestPoints || mains.protein[i]! < proteinLeft || !fits(a, extra, i, limits)) continue;
              const total = points + sameSourcePairs(itemsOf(a.first, a.second, lunch[mains.first[i]!]!, dinner[mains.second[i]!]!)) * options.sameSourcePoints;
              if (total > bestPoints || (total === bestPoints && bestHere >= 0 && comesBefore(i, bestHere, group, proteinLeft))) {
                bestPoints = total;
                bestHere = i;
              }
            }
            if (bestHere >= 0) best = { light: a, extra, main: bestHere };
          });
        }
      }
      const found = best as { light: Combo; extra: Extra; main: number } | null; // set in a callback, which TypeScript does not follow
      return found && { items: itemsOf(found.light.first, found.light.second, lunch[mains.first[found.main]!]!, dinner[mains.second[found.main]!]!), sides: found.extra.sides };
    },
  };
}
