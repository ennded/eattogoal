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

/** Two slots together, and their numbers added up. */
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

/** Combos with nearly the same calories. Sorting takes most of the time, so the second order is only made when it is needed. */
interface Bucket {
  /** Most protein first. */
  byProtein: Combo[];
  /** Most points first. Made by `pointsOrder`. */
  byPoints?: Combo[];
}

const BUCKET_KCAL = 25;
/** Sums of rounded numbers can be off by a tiny bit. */
const EPSILON = 1e-6;
const bucketOf = (kcal: number) => Math.floor(kcal / BUCKET_KCAL);

/** How many combos of the group have at least this much protein. */
function countWithProtein({ byProtein }: Bucket, protein: number): number {
  let low = 0;
  let high = byProtein.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (byProtein[middle]!.protein >= protein) low = middle + 1;
    else high = middle;
  }
  return low;
}

function sameSourcePairs(items: SearchItem[]): number {
  let pairs = 0;
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) if (items[i]!.source !== 'other' && items[i]!.source === items[j]!.source) pairs += 1;
  }
  return pairs;
}

const itemsOf = (combo: Combo) => [combo.first, combo.second].filter((x) => x !== null);

const NOTHING = { kcal: 0, protein: 0, fat: 0, costInr: 0 };

/** Every pair from two slots. undefined (a treat meal) counts as nothing. There are many pairs, so this stays plain and fast. */
function pairUp(first: SearchItem[] | undefined, second: SearchItem[] | undefined, secondIsMain: boolean, maxSoyaMains: number, proteinPoints: number): Combo[] {
  const combos: Combo[] = [];
  for (const a of first ?? [null]) {
    const x = a?.fitted ?? NOTHING;
    for (const b of second ?? [null]) {
      if (a && b && a.recipe.id === b.recipe.id) continue;
      const soyaMains = (a?.soya ? 1 : 0) + (secondIsMain && b?.soya ? 1 : 0);
      if (soyaMains > maxSoyaMains) continue;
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
 * groups that cannot reach the limits are skipped without looking inside.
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
  const morePoints = (a: Combo, b: Combo) => b.points - a.points;
  const moreProtein = (a: Combo, b: Combo) => b.protein - a.protein;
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
  const extrasFor = ({ second: snack }: Combo) => {
    const { sideClashes } = options;
    return snack && sideClashes ? extras.filter((extra) => !extra.sides.some((side) => sideClashes(side, snack))) : extras;
  };
  const sideProtein = Math.max(...extras.map((extra) => extra.protein));

  const light = pairUp(slots.breakfast, slots.snack, false, maxSoyaMains, options.extraProteinPoints).sort(moreProtein);
  const buckets = new Map<number, Bucket>();
  // The most points and the most protein the lunch and dinner half can add.
  let mainPoints = -Infinity;
  let mainProtein = -Infinity;
  for (const combo of pairUp(slots.lunch, slots.dinner, true, maxSoyaMains, options.extraProteinPoints)) {
    const key = bucketOf(combo.kcal);
    const bucket = buckets.get(key);
    if (bucket) bucket.byProtein.push(combo);
    else buckets.set(key, { byProtein: [combo] });
    mainPoints = Math.max(mainPoints, combo.points);
    mainProtein = Math.max(mainProtein, combo.protein);
  }
  for (const bucket of buckets.values()) bucket.byProtein.sort(moreProtein);
  const pointsOrder = (bucket: Bucket) => (bucket.byPoints ??= [...bucket.byProtein].sort(morePoints));

  const fits = (a: Combo, extra: Extra, b: Combo, limits: Omit<DayLimits, 'minProtein'>) => {
    const kcal = a.kcal + extra.kcal + b.kcal;
    if (a.soyaMains + b.soyaMains > maxSoyaMains) return false;
    if (kcal < limits.minKcal || kcal > limits.maxKcal || a.cost + extra.cost + b.cost > limits.maxCostInr) return false;
    const fatShare = ((a.fat + extra.fat + b.fat) * 9) / kcal;
    if (fatShare < limits.minFatShare || fatShare > limits.maxFatShare) return false;
    return !(sameRecipe(a.first, b.first) || sameRecipe(a.first, b.second) || sameRecipe(a.second, b.first) || sameRecipe(a.second, b.second));
  };
  /** The groups of the other half that can reach the calories together with this much. */
  const reachable = (kcal: number, limits: Omit<DayLimits, 'minProtein'>) => {
    const found: Bucket[] = [];
    for (let key = bucketOf(Math.max(0, limits.minKcal - kcal)); key <= bucketOf(limits.maxKcal - kcal); key++) {
      const bucket = buckets.get(key);
      if (bucket) found.push(bucket);
    }
    return found;
  };

  return {
    mostProtein(limits) {
      let most: number | null = null;
      for (const a of light) {
        if (most !== null && a.protein + sideProtein + mainProtein <= most) break; // nothing after this has more
        for (const extra of extrasFor(a)) {
          const protein = a.protein + extra.protein;
          if (most !== null && protein + mainProtein <= most) continue;
          for (const bucket of reachable(a.kcal + extra.kcal, limits)) {
            for (const b of bucket.byProtein) {
              if (most !== null && protein + b.protein <= most) break; // the rest of this group has less
              if (fits(a, extra, b, limits)) most = protein + b.protein;
            }
          }
        }
      }
      return most;
    },
    find(limits) {
      let best: { points: number; light: Combo; extra: Extra; main: Combo } | null = null;
      const needed = limits.minProtein - EPSILON;
      for (const a of light.filter((combo) => combo.protein + sideProtein + mainProtein >= needed).sort(morePoints)) {
        if (best && a.points + mainPoints <= best.points) break; // nothing after this is better
        for (const extra of extrasFor(a)) {
          const proteinLeft = needed - a.protein - extra.protein;
          const halfPoints = a.points + extra.points;
          if (mainProtein < proteinLeft || (best && halfPoints + mainPoints <= best.points)) continue;
          for (const bucket of reachable(a.kcal + extra.kcal, limits)) {
            const enough = countWithProtein(bucket, proteinLeft);
            if (enough === 0) continue;
            // When few combos have enough protein, looking only at those is much faster than going down the points.
            const few = enough * 4 < bucket.byProtein.length;
            const list = few ? bucket.byProtein : pointsOrder(bucket);
            for (let i = 0; i < (few ? enough : list.length); i++) {
              const b = list[i]!;
              const points = halfPoints + b.points;
              if (best && points <= best.points) {
                if (few) continue;
                break; // the rest of this group is not better
              }
              if (b.protein < proteinLeft || !fits(a, extra, b, limits)) continue;
              const total = points + sameSourcePairs([...itemsOf(a), ...itemsOf(b)]) * options.sameSourcePoints;
              if (!best || total > best.points) best = { points: total, light: a, extra, main: b };
            }
          }
        }
      }
      return best && { items: [...itemsOf(best.light), ...itemsOf(best.main)], sides: best.extra.sides };
    },
  };
}
