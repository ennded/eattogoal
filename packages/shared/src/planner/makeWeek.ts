import { buildGroceryList, mealNeeds, smallestPackInr, totalNeeds, type FoodGrams, type ShopItem } from '../grocery/groceryList.js';
import { balanceWeekWithFruit } from './addFruit.js';
import { PROTEIN_SHORT_WARNING } from './buildDay.js';
import { buildWeek, type BuiltWeek, type WeekContext, type WeekDay } from './buildWeek.js';
import { fitWeekToBudget } from './budgetWeek.js';
import { createRng } from './rng.js';

/** "Make a cheaper plan" starts from up to this many weeks, until one meets its targets as well as the shown plan. */
const CHEAPER_TRIES = 3;
/** For a user with an allergy, a week that misses its targets is built again up to this many times in total. */
const SAFE_TRIES = 3;
/** Most random seeds one plan can use. */
export const WEEK_SEEDS = CHEAPER_TRIES * SAFE_TRIES;

type NeedSources = Parameters<typeof mealNeeds>[1];

/** Everything for one plan, as plain data: it is copied to the planner's own thread. */
export interface MakeWeekInput {
  /** `preferLowCost` is true for "Make a cheaper plan". */
  context: WeekContext;
  /** `WEEK_SEEDS` random numbers, used in this order. The same input always gives the same week. */
  seeds: number[];
  /** The plan the user sees, for "Make a cheaper plan": the new one has to cost less. Its recipes can be retired since. */
  shown?: { days: WeekDay[]; recipes: NeedSources['recipes'] };
  /** What is still needed for today's meals of the plan before. */
  rest: FoodGrams[];
  /** The foods of `context`, and those of retired recipes. */
  foods: NeedSources['foods'];
  shop: { pantry: FoodGrams[]; items: ShopItem[] };
}

export type MakeWeekResult =
  | { ok: true; seed: number; week: BuiltWeek; listInr: number }
  | { ok: false; reason: 'no_recipes' | 'no_safe_plan' | 'no_cheaper_plan' };

/**
 * The day has all its meals and meets its targets, or is "a bit short" on protein inside the agreed limits. Only being
 * over the budget does not make a day unusable: the user is told about it.
 */
export const isUsable = (day: WeekDay): boolean =>
  !day.warnings.some((text) => text.startsWith('We could not find a')) &&
  (day.checkPassed || day.warnings.includes(PROTEIN_SHORT_WARNING) || day.failedRules.every((rule) => rule === 'budget'));

const failingDays = (days: { checkPassed: boolean }[]) => days.filter((day) => !day.checkPassed).length;

/** A new plan from start to end: build the week, fit it to the budget, add fruit, balance the calories. This can take seconds. */
export async function makeWeek({ context, seeds, shown, rest, foods, shop }: MakeWeekInput): Promise<MakeWeekResult> {
  let used = 0;
  const build = () => {
    const seed = seeds[used++];
    if (seed === undefined) throw new RangeError('Not enough seeds');
    return { seed, week: buildWeek(context, createRng(seed)) };
  };
  /** A cheaper week misses its targets on no more days than the plan the user sees. */
  const buildNext = () => {
    if (!shown) return build();
    for (let i = 0; i < CHEAPER_TRIES; i++) {
      const next = build();
      if (failingDays(next.week.days) <= failingDays(shown.days)) return next;
    }
    return null;
  };

  let built = buildNext();
  if (!built) return { ok: false, reason: 'no_cheaper_plan' };
  if (!built.week.days.some((day) => day.meals.some((meal) => meal.kind === 'recipe'))) return { ok: false, reason: 'no_recipes' };
  // With an allergy there are fewer dishes. A message is better than a week with missing meals or missed targets.
  if (context.profile.allergens.length > 0) {
    for (let tries = 1; tries < SAFE_TRIES && !built.week.days.every(isUsable); tries++) {
      built = buildNext();
      if (!built) return { ok: false, reason: 'no_cheaper_plan' };
    }
    if (!built.week.days.every(isUsable)) return { ok: false, reason: 'no_safe_plan' };
  }

  // The budget counts for the grocery list: full packs, minus food at home, with what is left of today in the old plan.
  const { weeklyBudgetInr, householdSize } = context.profile;
  // Most days are the same from one try to the next, so what a day needs is worked out once.
  const needsOfDay = new WeakMap<WeekDay, FoodGrams[]>();
  const priceOf = (days: WeekDay[], recipes: NeedSources['recipes'] = context.recipes) => {
    for (const day of days) if (!needsOfDay.has(day)) needsOfDay.set(day, mealNeeds(day.meals, { recipes, sides: context.sides ?? [], mealSides: context.mealSides, foods }, householdSize));
    const needs = totalNeeds([rest, ...days.map((day) => needsOfDay.get(day)!)]);
    return buildGroceryList(needs.map((need) => ({ ...need, name: '' })), shop.pantry, shop.items);
  };
  const shownInr = shown ? priceOf(shown.days, shown.recipes).totalCostInr : Infinity;
  // A cheaper plan has to cost less than the one the user sees, also when that one is inside the budget.
  const limitInr = Math.min(weeklyBudgetInr, shownInr - 1);
  const fitted = await fitWeekToBudget(built.week, context, {
    seed: built.seed,
    limitInr,
    price: (week) => priceOf(week.days),
    packInr: (foodId) => smallestPackInr(foodId, shop.pantry, shop.items),
  });
  if (fitted.list.totalCostInr >= shownInr) return { ok: false, reason: 'no_cheaper_plan' };
  // The week has fruit next to its meals now. Last: the average calories of the week close to the target, inside the same budget. The closest week is fine too.
  const balanced = await balanceWeekWithFruit(fitted.week, fitted.withoutFruit, context, { price: (days) => priceOf(days), limitInr });
  return { ok: true, seed: built.seed, week: balanced.week, listInr: balanced.list.totalCostInr };
}
