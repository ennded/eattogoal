import type { GroceryList } from '../grocery/groceryList.js';
import { CHECK_PLAN_CALORIE_TOLERANCE_PERCENT } from '../nutrition/constants.js';
import { mealSplit } from '../nutrition/mealSplit.js';
import { portionsFor, scoreContextFor } from './buildDay.js';
import { WEEK_DAYS, eatenRecipeSet, isNumberWarning, summarizeWeek, type BuiltWeek, type WeekContext, type WeekDay, type WeekMeal } from './buildWeek.js';
import { dayContext, hasOtherVersion, mealClashes, toMeal, weekAround, withMeals } from './changeDay.js';
import { rejectReason, slotCalorieShare } from './filter.js';
import { mealName, recipeOfMeal } from './pairMeal.js';
import { scoreRecipe } from './score.js';
import { soyaProblems } from './soya.js';

/** The average calories of a new week stay this close to the target. Each day keeps its own limit of 10%. */
export const WEEK_CALORIE_TOLERANCE = 0.03;
/** Days are not moved further away than this when another change can help. */
const GOOD_DAY = 0.05;
/** Most changes that are looked at for one week. A number and not a time, so the same input always gives the same week. */
export const MAX_BALANCE_TRIES = 10_000;
/** After this many tries other requests get a turn. */
const TRIES_PER_TURN = 100;

export interface BalanceOptions {
  /** The grocery list of a week: full packs, minus food at home. */
  price: (days: WeekDay[]) => GroceryList;
  /** The grocery total stays at or below this. A week that is above it already does not get more expensive. */
  limitInr: number;
  maxTries?: number;
  /** Called now and then. The API lets other requests run here. */
  pause?: () => Promise<void>;
}

/**
 * Why a week is still more than 3% away from the target.
 * - budget: a change would help, but the grocery list would cost too much.
 * - floor: a change would help, but a day would go below the lowest safe calories.
 * - no_dish: no portion or dish helps inside the daily limits, protein, allergy, diet, Jain, variety and soya rules.
 * - tries: `maxTries` was reached.
 */
export type BalanceStop = 'budget' | 'floor' | 'no_dish' | 'tries';

export interface BalancedWeek {
  week: BuiltWeek;
  list: GroceryList;
  /** null: the average is within 3%. */
  stoppedBy: BalanceStop | null;
  /** How many changes were looked at. */
  tries: number;
}

/** All calories of the day, with what is noted for treat meals. */
const kcalOf = (day: WeekDay) => day.totals.kcal + day.treatKcal;

/** How far the average of the week is from the target, as a share: -0.04 is 4% too low. */
export function weekCalorieGap(days: WeekDay[], targetKcal: number): number {
  return days.reduce((sum, day) => sum + kcalOf(day), 0) / (targetKcal * WEEK_DAYS) - 1;
}

interface Change {
  index: number;
  /** The planned meal in its new portion, or another dish. */
  from: WeekMeal;
  meal: WeekMeal;
  reason: string;
  /** Lower comes first. */
  order: number[];
}

const compare = (a: Change, b: Change) => {
  for (let i = 0; i < a.order.length; i++) if (a.order[i] !== b.order[i]) return a.order[i]! - b.order[i]!;
  return a.index - b.index || `${a.meal.slot}${a.meal.recipeId}`.localeCompare(`${b.meal.slot}${b.meal.recipeId}`) || a.meal.portion - b.meal.portion;
};

/**
 * Brings the average calories of a new week within 3% of the target: first with other portions of the same dishes, then with
 * other dishes, one change at a time. Every change brings the average closer, and is only kept when the day passes all
 * checks it passed before, protein that is short does not get shorter, and the grocery list stays inside the budget.
 * When 3% is not possible, the closest week that was found comes back. Pinned dishes and treat meals stay.
 */
export async function balanceWeek(first: BuiltWeek, context: WeekContext, { price, limitInr, maxTries = MAX_BALANCE_TRIES, pause }: BalanceOptions): Promise<BalancedWeek> {
  const target = context.targets.calories;
  let { days, misses } = first;
  let list = price(days);
  const highestInr = Math.max(limitInr, list.totalCostInr);
  let tries = 0;
  let stoppedBy: BalanceStop | null = null;
  /** Changes that a day cannot have, and why. They stay out until that day itself changes, so they use no more tries. */
  const refused = new Map<WeekDay, Map<string, BalanceStop>>();
  const missesOfDay = new Map<WeekDay, number>();
  const gapNow = () => weekCalorieGap(days, target);
  const isBalanced = () => Math.abs(gapNow()) <= WEEK_CALORIE_TOLERANCE;

  /** Makes the first change that is allowed. A string: why there is none. */
  const makeOne = async (changes: Change[]): Promise<true | BalanceStop> => {
    let blocked: BalanceStop = 'no_dish';
    const soyaBefore = soyaProblems(days, context.recipes, context.foods);
    for (const change of changes.sort(compare)) {
      const day = days[change.index]!;
      const key = `${change.meal.slot}|${change.meal.recipeId}|${change.meal.portion}`;
      const known = refused.get(day)?.get(key);
      if (known) {
        if (known === 'floor' && blocked === 'no_dish') blocked = 'floor';
        continue;
      }
      if (tries >= maxTries) return 'tries';
      tries += 1;
      if (tries % TRIES_PER_TURN === 0) await pause?.();
      if (!missesOfDay.has(day)) missesOfDay.set(day, withMeals(context, day, day.meals).misses);
      const missesBefore = missesOfDay.get(day)!;
      const after = withMeals(context, day, day.meals.map((m) => (m === change.from ? change.meal : m)));
      const newRules = after.day.failedRules.filter((rule) => !day.failedRules.includes(rule));
      const shorter = !day.failedRules.includes('protein') ? false : after.day.totals.protein < day.totals.protein;
      if (newRules.length > 0 || shorter || after.misses > missesBefore) {
        const why: BalanceStop = newRules.length === 1 && newRules[0] === 'floor' && !shorter ? 'floor' : 'no_dish';
        if (blocked === 'no_dish') blocked = why;
        refused.set(day, (refused.get(day) ?? new Map<string, BalanceStop>()).set(key, why));
        continue;
      }
      const newDays = days.map((d, i) => (i === change.index ? { ...after.day, reasons: [...day.reasons, change.reason] } : d));
      if (soyaProblems(newDays, context.recipes, context.foods).some((problem) => !soyaBefore.includes(problem))) continue;
      if (mealClashes(after.day.meals.filter((m) => m.slot === change.meal.slot), context)) continue;
      const newList = price(newDays);
      if (newList.totalCostInr > highestInr || newList.unpricedCount > list.unpricedCount) {
        blocked = 'budget';
        continue;
      }
      days = newDays;
      list = newList;
      misses += after.misses - missesBefore;
      return true;
    }
    return blocked;
  };

  /** Null when this change does not bring the average closer, or takes the day over its own limit. `rest`: what decides between equal days. */
  const orderOf = (index: number, delta: number, rest: (gapAfter: number) => number[]): number[] | null => {
    const gap = gapNow();
    const gapAfter = gap + delta / (target * WEEK_DAYS);
    if (Math.abs(gapAfter) >= Math.abs(gap)) return null;
    const offBefore = kcalOf(days[index]!) / target - 1;
    const offAfter = offBefore + delta / target;
    if (Math.abs(offAfter) > CHECK_PLAN_CALORIE_TOLERANCE_PERCENT && Math.abs(offAfter) > Math.abs(offBefore)) return null;
    // First changes that leave a good day, then the day that is furthest off in the direction of the week.
    return [Math.abs(offAfter) > GOOD_DAY && Math.abs(offAfter) > Math.abs(offBefore) ? 1 : 0, ...rest(gapAfter), -Math.sign(gap) * offBefore, Math.abs(offAfter)];
  };

  /** Each dish of the week in its next normal portion up or down. */
  const portionChanges = (): Change[] => {
    const direction = -Math.sign(gapNow());
    return days.flatMap((day, index) =>
      day.meals.flatMap((from): Change[] => {
        const recipe = from.kind === 'recipe' ? recipeOfMeal(from, context) : undefined;
        if (!recipe) return [];
        const steps = portionsFor(dayContext(context, day), from.slot, recipe).filter((p) => (p.portion - from.portion) * direction > 1e-3);
        const fitted = direction > 0 ? steps[0] : steps.at(-1);
        const order = fitted && orderOf(index, fitted.kcal - from.kcal, () => []);
        if (!fitted || !order) return [];
        return [{ index, from, meal: { ...from, name: mealName(recipe, fitted.portion), ...fitted }, reason: `calories: ${from.slot} is now ${fitted.homeMeasure} (${from.kcal} to ${fitted.kcal} kcal), for the average of the week`, order }];
      }),
    );
  };

  /** Another dish in place of one that is not pinned, with the rules of a new week. */
  const dishChanges = (): Change[] => {
    const eaten = eatenRecipeSet(context);
    const liked = new Set(context.likedRecipeIds ?? []);
    const split = mealSplit(context.targets);
    const free = context.recipes.filter((r) => !hasOtherVersion(days, context, r));
    return days.flatMap((day, index) => {
      const forDay = dayContext(context, day);
      const { used, neighbours, recentMeals, proteinSourcesThisWeek } = weekAround(days, index, context);
      const out = new Set([...neighbours, ...day.meals.map((m) => m.recipeId)]);
      return day.meals.flatMap((from): Change[] => {
        if (from.kind !== 'recipe' || from.isPinned) return [];
        const candidates = free.filter(
          (r) =>
            !out.has(r.id) &&
            (used.get(r.id) ?? 0) < (liked.has(r.id) ? 2 : 1) &&
            (eaten.size > 0 && !eaten.has(r.id)) === from.isNewRecipe && // about 1 in 5 meals stays "new to you"
            rejectReason(r, context.profile, from.slot, { now: context.now, slotCalorieShare: slotCalorieShare(split, from.slot) }) === null,
        );
        const scoring = scoreContextFor({ ...forDay, recentMeals, proteinSourcesThisWeek }, from.slot, candidates, []);
        return candidates.flatMap((recipe) => {
          const { score } = scoreRecipe(recipe, scoring);
          return portionsFor(forDay, from.slot, recipe).flatMap((fitted): Change[] => {
            // A dish that brings the week inside the 3% comes first, and of those the one with the best score.
            const order = orderOf(index, fitted.kcal - from.kcal, (gapAfter) => [Math.max(0, Math.abs(gapAfter) - WEEK_CALORIE_TOLERANCE), -score]);
            if (!order) return [];
            return [{ index, from, meal: toMeal(recipe, from.slot, fitted, from.isNewRecipe, false), reason: `calories: ${from.slot} is now ${recipe.name} in place of ${from.name}, for the average of the week`, order }];
          });
        });
      });
    });
  };

  while (!isBalanced()) {
    const portions = await makeOne(portionChanges());
    if (portions === true) continue;
    const dishes = portions === 'tries' ? portions : await makeOne(dishChanges());
    if (dishes === true) continue;
    // The budget is the reason when it stopped a change that was fine in every other way.
    stoppedBy = dishes === 'tries' ? dishes : ([portions, dishes].find((s) => s === 'budget') ?? [portions, dishes].find((s) => s === 'floor') ?? 'no_dish');
    break;
  }

  if (days === first.days) return { week: first, list, stoppedBy, tries };
  const { warnings, ...numbers } = summarizeWeek(days, context.profile);
  return { week: { ...first, days, ...numbers, misses, warnings: [...first.warnings.filter((w) => !isNumberWarning(w)), ...warnings] }, list, stoppedBy, tries };
}
