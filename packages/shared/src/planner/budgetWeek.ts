import type { GroceryLine, GroceryList } from '../grocery/groceryList.js';
import { mealTypeSchema, type MealType } from '../schemas/enums.js';
import { ENOUGH_FRUIT_GRAMS, addFruit, fruitGramsOfDay, usableFruits } from './addFruit.js';
import { WEEK_DAYS, buildWeek, type BuiltWeek, type WeekContext } from './buildWeek.js';
import { rejectReason } from './filter.js';
import { FRUIT_GRAMS, isPlainFruit } from './plainFruit.js';
import { createRng } from './rng.js';

/** A cheaper week keeps at least this many different dishes, or as many as the first week had when that is fewer. */
export const MIN_DIFFERENT_DISHES = 18;
/** Most weeks that are built to find one inside the budget. A number and not a time, so the same input always gives the same week. */
export const MAX_BUDGET_TRIES = 48;
/** This share of the tries looks for a week that keeps home recipes and fruit. The rest is for the last step, if nothing fits. */
const KEEPING_SHARE = 0.5;
/** A week inside the budget should have at least this share of home recipes (4 of 28 meals)... */
export const MIN_HOME_SHARE = 1 / 7;
/** ...and at least this share of the fruit of the first week. Both are wishes: the budget comes first. */
export const MIN_FRUIT_SHARE = 0.9;
/** A small set keeps the foods of one home recipe for each this many foods: 8, 6 and 4 recipes. */
const FOODS_PER_HOME_DISH = 3;
/** About how many different foods the small sets have. The largest comes first: it leaves the most variety. */
export const FOOD_SET_SIZES = [24, 18, 14] as const;
/** A small set of foods keeps at least this many dishes for each meal, or all of them when there are fewer. */
const MIN_DISHES_PER_MEAL = 8;

export interface FitOptions {
  seed: number;
  /** Stop at the first week with a grocery total at or below this. */
  limitInr: number;
  /** The grocery list of a week: full packs, minus food at home. */
  price: (week: BuiltWeek) => GroceryList;
  /** What the smallest pack of a food costs, less what is at home (see `smallestPackInr`). Only used to compare foods. */
  packInr: (foodId: string) => number;
  /** Called between two tries. The API lets other requests run here. */
  pause?: () => Promise<void>;
  maxTries?: number;
}

export interface FittedWeek {
  week: BuiltWeek;
  /** The same week before fruit was added, with the portions it had then. `week` itself when there is no added fruit. */
  withoutFruit: BuiltWeek;
  list: GroceryList;
  /** False: `week` has the lowest total that was found, and it is above the limit. */
  fits: boolean;
}

const mealsMissing = (week: BuiltWeek) => week.days.flatMap((d) => d.warnings).filter((text) => text.startsWith('We could not find a')).length;
const daysMissed = (week: BuiltWeek) => week.days.filter((d) => !d.checkPassed).length;
const differentDishes = (week: BuiltWeek) => new Set(week.days.flatMap((d) => d.meals).flatMap((m) => (m.kind === 'recipe' ? [m.recipeId] : []))).size;

/** Rupees paid for the part of the packs that the week does not use. */
const wastedInr = (line: GroceryLine) => (line.packGrams > 0 ? ((line.costInr ?? 0) * line.leftoverGrams) / line.packGrams : 0);

interface Dish {
  id: string;
  /** Foods that are bought for it: an optional ingredient (0 g) does not count. */
  foodIds: Set<string>;
  slots: MealType[];
  pinned: boolean;
  home: boolean;
  ownRegion: boolean;
}

/** The dishes this user may eat (diet, allergy, "I avoid"), whatever they cost. Plain fruit is added later (`addFruit`). */
function usableDishes(context: WeekContext): Dish[] {
  const pinned = new Set((context.pins ?? []).map((p) => p.recipeId));
  const { region } = context.profile;
  return context.recipes
    .filter((recipe) => !isPlainFruit(recipe, context.foods))
    .map((recipe) => ({
      id: recipe.id,
      foodIds: new Set(recipe.ingredients.filter((i) => i.rawGrams > 0).map((i) => i.foodId)),
      slots: mealTypeSchema.options.filter((slot) => rejectReason(recipe, context.profile, slot, { now: context.now, slotCalorieShare: 1, ignoreBudget: true }) === null),
      pinned: pinned.has(recipe.id),
      home: recipe.fromSource === true,
      ownRegion: region !== undefined && recipe.regions.includes(region),
    }))
    .filter((dish) => dish.slots.length > 0);
}

/** Fruit that this user may eat, and that is eaten as fruit. Never left out to save money. */
function fruitFoods(context: WeekContext, dishes: readonly Dish[]): Set<string> {
  const usable = new Set(dishes.map((dish) => dish.id));
  const ids = context.recipes.filter((r) => usable.has(r.id)).flatMap((r) => r.ingredients.filter((i) => i.rawGrams >= FRUIT_GRAMS).map((i) => i.foodId));
  return new Set(ids.filter((id) => context.foods[id]?.category === 'fruit'));
}

function countUses(dishes: readonly Dish[]): Map<string, number> {
  const uses = new Map<string, number>();
  for (const id of dishes.flatMap((dish) => [...dish.foodIds])) uses.set(id, (uses.get(id) ?? 0) + 1);
  return uses;
}

/** Home recipes in the order they are kept: the user's own region first, then the one that adds the least cost to those before it. */
function homeDishesToKeep(dishes: readonly Dish[], packInr: FitOptions['packInr'], most: number): Dish[] {
  const uses = countUses(dishes);
  const have = new Set<string>();
  const kept: Dish[] = [];
  let left = dishes.filter((dish) => dish.home);
  while (kept.length < most && left.length > 0) {
    const own = left.filter((dish) => dish.ownRegion);
    const next = (own.length > 0 ? own : left)
      .map((dish) => ({ dish, adds: [...dish.foodIds].filter((id) => !have.has(id)).reduce((sum, id) => sum + packInr(id) / uses.get(id)!, 0) }))
      .sort((a, b) => a.adds - b.adds || a.dish.id.localeCompare(b.dish.id))[0]!.dish;
    kept.push(next);
    for (const id of next.foodIds) have.add(id);
    left = left.filter((dish) => dish !== next);
  }
  return kept;
}

interface FoodSet {
  /** Foods to leave out. */
  without: ReadonlySet<string>;
  /** Foods that stay, also in the steps after this one. */
  keep: ReadonlySet<string>;
}

/**
 * Foods to leave out so that the dishes that stay need only about `sizes[i]` different foods. Again and again the food goes
 * whose pack costs the most for each dish that needs it. A food stays when a meal would have too few dishes without it, when a
 * pinned dish needs it, or when it is in `keep` or in one of the first `homeDishes`. So a set can be larger than asked.
 * Sets that are the same are given once.
 */
function smallFoodSets(dishes: readonly Dish[], packInr: FitOptions['packInr'], keep: ReadonlySet<string>, homeDishes: readonly Dish[]): FoodSet[] {
  const slots = mealTypeSchema.options;
  let left = [...dishes];
  const dishesFor = (slot: MealType, list: readonly Dish[]) => list.filter((dish) => dish.slots.includes(slot)).length;
  const fewest = new Map(slots.map((slot) => [slot, Math.min(MIN_DISHES_PER_MEAL, dishesFor(slot, left))]));
  const needed = new Set(left.filter((dish) => dish.pinned).flatMap((dish) => [...dish.foodIds]));
  const out = new Set<string>();
  const sets: FoodSet[] = [];
  for (const size of FOOD_SET_SIZES) {
    const kept = new Set([...keep, ...homeDishes.slice(0, Math.floor(size / FOODS_PER_HOME_DISH)).flatMap((dish) => [...dish.foodIds])]);
    for (;;) {
      const uses = countUses(left);
      if (uses.size <= size) break;
      const worst = [...uses]
        .filter(([id]) => !needed.has(id) && !kept.has(id))
        .map(([id, count]) => ({ id, perDish: packInr(id) / count }))
        .sort((a, b) => b.perDish - a.perDish || a.id.localeCompare(b.id))[0];
      if (!worst) break;
      const rest = left.filter((dish) => !dish.foodIds.has(worst.id));
      if (slots.some((slot) => dishesFor(slot, rest) < fewest.get(slot)!)) {
        needed.add(worst.id);
        continue;
      }
      out.add(worst.id);
      left = rest;
    }
    if (out.size > (sets.at(-1)?.without.size ?? 0)) sets.push({ without: new Set(out), keep: kept });
  }
  return sets;
}

interface Candidate {
  /** Without added fruit. */
  week: BuiltWeek;
  list: GroceryList;
  /** The same week with the fruit that the budget has room for. */
  filled: Pick<FittedWeek, 'week' | 'list'>;
  /** Foods that this week was built without. */
  without: ReadonlySet<string>;
  /** Home recipes count 4, the fruit that the first week had in its dishes 2, and enough fruit on an average day 1. */
  keeps: number;
}

/**
 * Looks for a week whose GROCERY LIST is inside the budget. Shops sell full packs, so the way to spend less is to use fewer
 * different foods. The steps:
 * 1. all foods, but low-cost dishes;
 * 2. a week from a small set of foods, the largest set first, so the user keeps as much variety as the budget allows. With many
 *    dishes to choose from this matters most: a week from all of them needs a little of very many foods. Each set keeps the
 *    foods of some home recipes, the user's own region first;
 * 3. from each of those weeks, the food with the most money in unused packs is left out and the week is built again;
 * 4. only when no week fits: steps 2 and 3 again without a place for home recipes.
 * Steps 1 to 3 give points to home recipes and fruit. They stop at the first week that fits and has enough of both, else the
 * week that fits and keeps the most of them is used. Fruit is never left out to save money.
 * A week is only used when
 * - the days are no further from their targets, and no meal is missing;
 * - there are enough different dishes (`MIN_DIFFERENT_DISHES`);
 * - no more foods are without a price (a total that is low because prices are missing is not cheaper).
 * Every week that fits gets fruit next to its meals, as far as the budget has room (`addFruit`).
 * Diet, allergy and "I avoid" rules are those of `buildWeek`: they are never relaxed. Pinned dishes stay.
 */
export async function fitWeekToBudget(first: BuiltWeek, context: WeekContext, options: FitOptions): Promise<FittedWeek> {
  const { seed, limitInr, price, packInr, pause, maxTries = MAX_BUDGET_TRIES } = options;
  const firstList = price(first);
  const fill = (week: BuiltWeek) => addFruit(week, context, { price: (days) => price({ ...week, days }), limitInr });
  if (firstList.totalCostInr <= limitInr) return { ...fill(first), withoutFruit: first, fits: true };

  const pinned = new Set((context.pins ?? []).map((p) => p.recipeId));
  const minDishes = Math.min(MIN_DIFFERENT_DISHES, differentDishes(first));
  const dishes = usableDishes(context);
  const fruit = fruitFoods(context, dishes);
  const home = new Set(dishes.filter((dish) => dish.home).map((dish) => dish.id));
  const preferRecipeIds = dishes.filter((dish) => dish.home || [...dish.foodIds].some((id) => fruit.has(id))).map((dish) => dish.id);

  const plannedDishes = (week: BuiltWeek) => week.days.flatMap((d) => d.meals).flatMap((m) => (m.kind === 'recipe' ? [m.recipeId!] : []));
  const fruitGrams = (list: GroceryList) => list.items.reduce((sum, line) => sum + (fruit.has(line.foodId) ? line.neededGrams : 0), 0);
  const minHomeMeals = Math.min(home.size, Math.ceil(plannedDishes(first).length * MIN_HOME_SHARE));
  const minFruitGrams = fruitGrams(firstList) * MIN_FRUIT_SHARE;
  const canAddFruit = usableFruits(context).length > 0;
  const enoughFruit = (week: BuiltWeek) => !canAddFruit || week.days.reduce((sum, day) => sum + fruitGramsOfDay(day, context), 0) >= ENOUGH_FRUIT_GRAMS * WEEK_DAYS;
  const keepsOf = ({ week, list, filled }: Omit<Candidate, 'keeps'>) =>
    (plannedDishes(week).filter((id) => home.has(id)).length >= minHomeMeals ? 4 : 0) + (fruitGrams(list) >= minFruitGrams ? 2 : 0) + (enoughFruit(filled.week) ? 1 : 0);

  let cheapest: Candidate = { week: first, list: firstList, filled: { week: first, list: firstList }, without: new Set(), keeps: 0 };
  let fitting: Candidate | null = null;
  let tries = 0;

  /** The week without these foods, or null when it may not be used. */
  const tryWithout = async (without: ReadonlySet<string>, prefer: boolean): Promise<Candidate | null> => {
    await pause?.();
    tries += 1;
    const week = buildWeek(
      {
        ...context,
        preferLowCost: true,
        ...(prefer ? { preferRecipeIds } : {}),
        // An optional ingredient (0 g) is not bought, so it does not count.
        recipes: context.recipes.filter((r) => pinned.has(r.id) || !r.ingredients.some((i) => i.rawGrams > 0 && without.has(i.foodId))),
        sides: context.sides?.filter((s) => !s.foodIds.some((id) => without.has(id))),
      },
      createRng(seed),
    );
    if (week.misses > first.misses || daysMissed(week) > daysMissed(first) || mealsMissing(week) > mealsMissing(first)) return null;
    if (differentDishes(week) < minDishes) return null;
    const list = price(week);
    if (list.unpricedCount > firstList.unpricedCount) return null;
    const built = { week, list, filled: list.totalCostInr <= limitInr ? fill(week) : { week, list }, without };
    const found = { ...built, keeps: keepsOf(built) };
    if (list.totalCostInr < cheapest.list.totalCostInr) cheapest = found;
    if (list.totalCostInr <= limitInr && (fitting === null || found.keeps > fitting.keeps)) fitting = found;
    return found;
  };

  /** Steps 2 and 3, from these sets. */
  const search = async (sets: readonly FoodSet[], prefer: boolean, lastTry: number, goOn: () => boolean) => {
    const starts: { from: Candidate; keep: ReadonlySet<string> }[] = [];
    for (const { without, keep } of sets) {
      if (!goOn() || tries >= lastTry) return;
      const from = await tryWithout(without, prefer);
      if (from) starts.push({ from, keep });
    }
    if (starts.length === 0) starts.push({ from: cheapest, keep: fruit });
    for (const [index, { from, keep }] of starts.entries()) {
      // Each start gets the same share of the tries that are left.
      const until = tries + Math.ceil((lastTry - tries) / (starts.length - index));
      const tried = new Set<string>();
      let current = from;
      while (goOn() && tries < until) {
        const next = current.list.items
          .filter((line) => (line.costInr ?? 0) > 0 && !tried.has(line.foodId) && !keep.has(line.foodId))
          .sort((a, b) => wastedInr(b) - wastedInr(a) || a.foodId.localeCompare(b.foodId))[0];
        if (!next) break;
        tried.add(next.foodId);
        const cheaper = await tryWithout(new Set([...current.without, next.foodId]), prefer);
        if (cheaper && cheaper.list.totalCostInr < current.list.totalCostInr) current = cheaper;
      }
    }
  };

  // Without home recipes there is nothing to give up in a last step.
  const keepingTries = home.size > 0 ? Math.ceil(maxTries * KEEPING_SHARE) : maxTries;
  const keepsAll = () => fitting?.keeps === 7;
  if (keepingTries > 0) await tryWithout(new Set(), true);
  const homeDishes = homeDishesToKeep(dishes, packInr, Math.floor(FOOD_SET_SIZES[0] / FOODS_PER_HOME_DISH));
  if (!keepsAll()) await search(smallFoodSets(dishes, packInr, fruit, homeDishes), true, keepingTries, () => !keepsAll());
  if (!fitting && home.size > 0) await search(smallFoodSets(dishes, packInr, fruit, []), false, maxTries, () => !fitting);

  const { week: withoutFruit, filled: { week, list } } = fitting ?? cheapest;
  return { week, withoutFruit, list, fits: list.totalCostInr <= limitInr };
}
