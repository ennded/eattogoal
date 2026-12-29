import type { GroceryLine, GroceryList } from '../grocery/groceryList.js';
import { buildWeek, type BuiltWeek, type WeekContext } from './buildWeek.js';
import { createRng } from './rng.js';

/** A cheaper week keeps at least this many different dishes, or as many as the first week had when that is fewer. */
export const MIN_DIFFERENT_DISHES = 18;
/** Most weeks that are built to find one inside the budget. A number and not a time, so the same input always gives the same week. */
export const MAX_BUDGET_TRIES = 15;

export interface FitOptions {
  seed: number;
  /** Stop at the first week with a grocery total at or below this. */
  limitInr: number;
  /** The grocery list of a week: full packs, minus food at home. */
  price: (week: BuiltWeek) => GroceryList;
  /** Called between two tries. The API lets other requests run here. */
  pause?: () => Promise<void>;
  maxTries?: number;
}

export interface FittedWeek {
  week: BuiltWeek;
  list: GroceryList;
  /** False: `week` has the lowest total that was found, and it is above the limit. */
  fits: boolean;
}

const mealsMissing = (week: BuiltWeek) => week.days.flatMap((d) => d.warnings).filter((text) => text.startsWith('We could not find a')).length;
const daysMissed = (week: BuiltWeek) => week.days.filter((d) => !d.checkPassed).length;
const differentDishes = (week: BuiltWeek) => new Set(week.days.flatMap((d) => d.meals).flatMap((m) => (m.kind === 'recipe' ? [m.recipeId] : []))).size;

/** Rupees paid for the part of the packs that the week does not use. */
const wastedInr = (line: GroceryLine) => (line.packGrams > 0 ? ((line.costInr ?? 0) * line.leftoverGrams) / line.packGrams : 0);

/**
 * Looks for a week whose GROCERY LIST is inside the budget. Shops sell full packs, so the way to spend less is to use fewer
 * different foods: the food with the most money in unused packs is left out, and the week is built again without its dishes.
 * That is kept only when the list costs less, and
 * - the days are no further from their targets, and no meal is missing;
 * - there are enough different dishes (`MIN_DIFFERENT_DISHES`);
 * - no more foods are without a price (a total that is low because prices are missing is not cheaper).
 * Diet, allergy and "I avoid" rules are those of `buildWeek`: they are never relaxed. Pinned dishes stay.
 */
export async function fitWeekToBudget(first: BuiltWeek, context: WeekContext, options: FitOptions): Promise<FittedWeek> {
  const { seed, limitInr, price, pause, maxTries = MAX_BUDGET_TRIES } = options;
  const pinned = new Set((context.pins ?? []).map((p) => p.recipeId));
  const minDishes = Math.min(MIN_DIFFERENT_DISHES, differentDishes(first));
  const buildWithout = (foodIds: ReadonlySet<string>) =>
    buildWeek(
      {
        ...context,
        preferLowCost: true,
        recipes: context.recipes.filter((r) => pinned.has(r.id) || !r.ingredients.some((i) => foodIds.has(i.foodId))),
        sides: context.sides?.filter((s) => !s.foodIds.some((id) => foodIds.has(id))),
      },
      createRng(seed),
    );

  let best = { week: first, list: price(first) };
  let without = new Set<string>();
  const tried = new Set<string>();
  const accept = (week: BuiltWeek): boolean => {
    if (week.misses > first.misses || daysMissed(week) > daysMissed(first) || mealsMissing(week) > mealsMissing(first)) return false;
    if (differentDishes(week) < minDishes) return false;
    const list = price(week);
    if (list.unpricedCount > best.list.unpricedCount || list.totalCostInr >= best.list.totalCostInr) return false;
    best = { week, list };
    return true;
  };

  for (let i = 0; i < maxTries && best.list.totalCostInr > limitInr; i++) {
    await pause?.();
    if (i === 0) {
      accept(buildWithout(without)); // the same foods, but low-cost dishes
      continue;
    }
    const next = best.list.items
      .filter((line) => (line.costInr ?? 0) > 0 && !tried.has(line.foodId))
      .sort((a, b) => wastedInr(b) - wastedInr(a) || a.foodId.localeCompare(b.foodId))[0];
    if (!next) break;
    tried.add(next.foodId);
    const fewer = new Set([...without, next.foodId]);
    if (accept(buildWithout(fewer))) without = fewer;
  }
  return { ...best, fits: best.list.totalCostInr <= limitInr };
}
