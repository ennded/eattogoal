import { buildGroceryList, mealNeeds, smallestPackInr, totalNeeds, type FoodGrams, type ShopItem } from '../grocery/groceryList.js';
import { balanceWeekWithFruit } from './addFruit.js';
import { PROTEIN_SHORT_WARNING } from './buildDay.js';
import { buildWeek, type BuiltWeek, type WeekContext, type WeekDay } from './buildWeek.js';
import { fitWeekToBudget } from './budgetWeek.js';
import { createRng } from './rng.js';
import { contextWith, dishesWith, isOftenEnough, noDishReason, placeWanted, timesInWeek, withoutOurPins, worseThan, WANTED_TIMES, type WantedMiss, type WantedResult } from './wantedFoods.js';

/** "Make a cheaper plan" starts from up to this many weeks, until one meets its targets as well as the shown plan. */
const CHEAPER_TRIES = 3;
/** For a user with an allergy, a week that misses its targets is built again up to this many times in total. */
const SAFE_TRIES = 3;
/**
 * A week with picked foods looks at this many weeks to get inside the budget, not `MAX_BUDGET_TRIES`: up to 7 such weeks are
 * made for one plan, and a plan may not take longer than the planner's limit.
 */
const WANTED_BUDGET_TRIES = 12;
/** With more picked foods than this there is no room for each of them 3 times, so that is not tried. */
const MOST_FOR_AIM = 2;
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
  | { ok: true; seed: number; week: BuiltWeek; listInr: number; /** One for each picked food, in the same order. Missing: nothing was picked. */ wanted?: WantedResult[] }
  | { ok: false; reason: 'no_recipes' | 'no_safe_plan' | 'no_cheaper_plan' };

/**
 * The day has all its meals and meets its targets, or is "a bit short" on protein inside the agreed limits. Only being
 * over the budget does not make a day unusable: the user is told about it.
 */
export const isUsable = (day: WeekDay): boolean =>
  !day.warnings.some((text) => text.startsWith('We could not find a')) &&
  (day.checkPassed || day.warnings.includes(PROTEIN_SHORT_WARNING) || day.failedRules.every((rule) => rule === 'budget'));

const failingDays = (days: { checkPassed: boolean }[]) => days.filter((day) => !day.checkPassed).length;

type Made = Extract<MakeWeekResult, { ok: true }>;

/**
 * A new plan. Without picked foods it is one week (`makeOne`). With them, that week is the measure: a week where the picked
 * foods have a place is used only when it is as good in budget, calories, macros and soya. First all of them 3 times (for 1 or 2 foods), then
 * 2 times, then one food after the other, so a food that does not fit does not keep the others out. At most 8 weeks are made.
 */
export async function makeWeek(input: MakeWeekInput): Promise<MakeWeekResult> {
  const { context } = input;
  const wants = context.wantFoodIds ?? [];
  const plainContext: WeekContext = { ...context, wantFoodIds: undefined, recipes: context.recipes.some((r) => r.onlyIfPicked) ? context.recipes.filter((r) => !r.onlyIfPicked) : context.recipes };
  const plain = await makeOne({ ...input, context: plainContext });
  if (plain === 'budget') throw new Error('The plain week has no limits');
  if (!plain.ok || wants.length === 0) return plain;

  const why = new Map<string, WantedMiss>();
  for (const id of wants) {
    const reason = noDishReason(id, context);
    if (reason) why.set(id, reason);
  }
  const possible = wants.filter((id) => !why.has(id));
  const times = (made: Made, id: string) => timesInWeek(id, made.week.days, context.recipes);
  const isFine = (made: Made, id: string) => isOftenEnough(id, times(made, id), context.recipes);

  let best: Made = plain;
  let missed = new Map<string, WantedMiss>();
  /** Why this week cannot be used, or null: it is the best one now. */
  const attempt = async (ids: readonly string[], aim: number): Promise<WantedMiss | null> => {
    // Everyday food that is in the week often enough needs no place of its own.
    const needPlace = ids.filter((id) => !isFine(plain, id) || dishesWith(id, context.recipes).some((r) => r.onlyIfPicked));
    const { pins, short } = placeWanted(needPlace, aim, context, createRng(input.seeds[0]! ^ 0x5eed));
    const made = await makeOne({ ...input, context: { ...contextWith(pins, needPlace, context), wantFoodIds: [...ids] } }, { maxTries: WANTED_BUDGET_TRIES, maxInr: Math.max(context.profile.weeklyBudgetInr, plain.listInr) });
    if (made === 'budget') return 'budget';
    if (!made.ok) return 'targets';
    const worse = worseThan(plain, made, context);
    if (worse) return worse;
    missed = new Map([...missed, ...short]);
    const fine = (of: Made) => possible.filter((id) => isFine(of, id)).length;
    if (fine(made) > fine(best)) best = { ...made, week: withoutOurPins(made.week, plain.week, context.pins ?? []) };
    return null;
  };
  const allFine = () => possible.every((id) => isFine(best, id));

  if (!allFine()) {
    const tooMany = possible.length > MOST_FOR_AIM;
    const first = tooMany ? 'room' : await attempt(possible, WANTED_TIMES.aim);
    if (first !== null || !allFine()) {
      const second = await attempt(possible, WANTED_TIMES.min);
      if (first !== null && second !== null) {
        if (possible.length === 1) missed.set(possible[0]!, second);
        else {
          const kept: string[] = [];
          const refused = new Map<string, WantedMiss>();
          for (const id of possible) {
            const reason = await attempt([...kept, id], WANTED_TIMES.min);
            if (reason) refused.set(id, reason);
            else kept.push(id);
          }
          missed = new Map([...missed, ...refused]);
        }
      }
    }
  }

  return {
    ...best,
    wanted: wants.map((foodId) => {
      const count = times(best, foodId);
      return { foodId, times: count, why: count >= WANTED_TIMES.min ? null : (why.get(foodId) ?? missed.get(foodId) ?? 'room') };
    }),
  };
}

/**
 * One week from start to end: build it, fit it to the budget, add fruit, balance the calories. This can take seconds.
 * 'budget', only with `limits`: the week costs more than `maxInr`, so the last step is left out.
 */
async function makeOne({ context, seeds, shown, rest, foods, shop }: MakeWeekInput, limits?: { maxTries: number; maxInr: number }): Promise<MakeWeekResult | 'budget'> {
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
    maxTries: limits?.maxTries,
    price: (week) => priceOf(week.days),
    packInr: (foodId) => smallestPackInr(foodId, shop.pantry, shop.items),
  });
  if (fitted.list.totalCostInr >= shownInr) return { ok: false, reason: 'no_cheaper_plan' };
  if (limits && fitted.list.totalCostInr > limits.maxInr) return 'budget';
  // The week has fruit next to its meals now. Last: the average calories of the week close to the target, inside the same budget. The closest week is fine too.
  const balanced = await balanceWeekWithFruit(fitted.week, fitted.withoutFruit, context, { price: (days) => priceOf(days), limitInr });
  return { ok: true, seed: built.seed, week: balanced.week, listInr: balanced.list.totalCostInr };
}
