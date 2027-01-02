import type { GroceryList } from '../grocery/groceryList.js';
import { mealSplit } from '../nutrition/mealSplit.js';
import type { MealType } from '../schemas/enums.js';
import { WEEK_CALORIE_TOLERANCE, balanceWeek, weekCalorieGap, type BalanceOptions, type BalancedWeek } from './balanceWeek.js';
import { portionsFor } from './buildDay.js';
import { withDays, type BuiltWeek, type WeekContext, type WeekDay, type WeekMeal } from './buildWeek.js';
import { dayContext, mealClashes, toMeal, withMeals } from './changeDay.js';
import { rejectReason } from './filter.js';
import { mealName, recipeOfMeal } from './pairMeal.js';
import { FRUIT_GRAMS, isPlainFruit } from './plainFruit.js';
import { portionAt } from './portion.js';
import type { PlannerRecipe } from './types.js';
import { WANTED_TIMES } from './wantedFoods.js';

/** A day with this much fruit in its dishes gets no more. One serving is about 120 to 150 g, so the days come near 100 g. */
export const ENOUGH_FRUIT_GRAMS = 80;
/** Where a fruit may go. */
const FRUIT_SLOTS: readonly MealType[] = ['snack', 'breakfast'];

export interface FruitOptions {
  /** The grocery list of a week: full packs, minus food at home. */
  price: (days: WeekDay[]) => GroceryList;
  /** Fruit never takes the list above this. A week that is above it already gets no fruit. */
  limitInr: number;
  /** Only fruit that leaves the average calories of the week within 3%, or no further away than they are. */
  keepAverage?: boolean;
}

/** Grams of fruit one person eats on this day, without peel. Lemon juice and other small amounts do not count. */
export function fruitGramsOfDay(day: Pick<WeekDay, 'meals'>, context: Pick<WeekContext, 'recipes' | 'mealSides' | 'foods'>): number {
  return day.meals.reduce((sum, meal) => {
    const ingredients = meal.kind === 'recipe' ? (recipeOfMeal(meal, context)?.ingredients ?? []) : [];
    return sum + ingredients.reduce((s, i) => s + (i.rawGrams >= FRUIT_GRAMS && context.foods[i.foodId]?.category === 'fruit' ? i.rawGrams * meal.portion : 0), 0);
  }, 0);
}

/** The plain fruits this user may eat: approved, and fine for the diet, allergies, "I avoid", "never" and recent dislikes. */
export function usableFruits(context: WeekContext): PlannerRecipe[] {
  const fits = (r: PlannerRecipe, slot: MealType) => rejectReason(r, context.profile, slot, { now: context.now, slotCalorieShare: 1, ignoreBudget: true }) === null;
  return context.recipes.filter((r) => isPlainFruit(r, context.foods) && FRUIT_SLOTS.some((slot) => fits(r, slot)));
}

/**
 * Puts one serving of fruit next to the snack or breakfast of each day that has little fruit. The dishes stay. When a day has
 * no room for the calories, one dish may get its next smaller portion. A fruit is only added when the day passes every check it
 * passed before and the grocery list stays inside the limit.
 * Which fruit: not the one of the day before or after when another one fits, then the one used least this week, then the one
 * that adds the least to the bill. Same input, same week.
 */
export function addFruit(first: BuiltWeek, context: WeekContext, { price, limitInr, keepAverage = false }: FruitOptions): { week: BuiltWeek; list: GroceryList } {
  let list = price(first.days);
  const fruits = usableFruits(context);
  if (fruits.length === 0 || list.totalCostInr > limitInr) return { week: first, list };

  const split = mealSplit(context.targets);
  const fruitIds = new Set(fruits.map((r) => r.id));
  const fruitsOn = (day: WeekDay | undefined) => (day?.meals ?? []).flatMap((m) => (m.kind === 'recipe' && fruitIds.has(m.recipeId!) ? [m.recipeId!] : []));
  let { days, misses } = first;

  for (let index = 0; index < days.length; index++) {
    const day = days[index]!;
    if (fruitsOn(day).length > 0 || fruitGramsOfDay(day, context) >= ENOUGH_FRUIT_GRAMS) continue;
    const forDay = dayContext(context, day);
    const kcalIn = (slot: MealType) => day.meals.filter((m) => m.slot === slot).reduce((sum, m) => sum + m.kcal, 0);
    // The meal that has the most room, next to a planned dish.
    const slots = FRUIT_SLOTS.filter((slot) => day.meals.some((m) => m.slot === slot && m.kind === 'recipe')).sort(
      (a, b) => kcalIn(a) - split[a].calories - (kcalIn(b) - split[b].calories),
    );
    /** The meals as they are, then with one dish in its next smaller portion: the smallest cut first. */
    const lighter = day.meals
      .flatMap((from) => {
        const recipe = from.kind === 'recipe' ? recipeOfMeal(from, context) : undefined;
        const fitted = recipe && portionsFor(forDay, from.slot, recipe).filter((p) => p.portion < from.portion - 1e-3).at(-1);
        return fitted ? [{ cut: from.kcal - fitted.kcal, meals: day.meals.map((m): WeekMeal => (m === from ? { ...from, name: mealName(recipe, fitted.portion), ...fitted } : m)) }] : [];
      })
      .sort((a, b) => a.cut - b.cut);
    const bases = [day.meals, ...lighter.map((l) => l.meals)];
    const missesBefore = withMeals(context, day, day.meals).misses;

    const place = (fruit: PlannerRecipe, slot: MealType, meals: WeekMeal[]) => {
      const dish = toMeal(fruit, slot, portionAt(fruit, 1, context.foods), false, true);
      const last = meals.map((m) => m.slot).lastIndexOf(slot);
      const after = withMeals(context, day, [...meals.slice(0, last + 1), dish, ...meals.slice(last + 1)]);
      if (after.misses > missesBefore || after.day.failedRules.some((rule) => !day.failedRules.includes(rule))) return null;
      if (day.failedRules.includes('protein') && after.day.totals.protein < day.totals.protein) return null;
      if (mealClashes(after.day.meals.filter((m) => m.slot === slot), context)) return null;
      const newDays = days.map((d, i) => (i === index ? { ...after.day, reasons: [...day.reasons, `fruit: added ${fruit.name} to ${slot}`] } : d));
      const gap = (of: WeekDay[]) => Math.abs(weekCalorieGap(of, context.targets.calories));
      if (keepAverage && gap(newDays) > Math.max(WEEK_CALORIE_TOLERANCE, gap(days))) return null;
      const newList = price(newDays);
      if (newList.totalCostInr > limitInr || newList.unpricedCount > list.unpricedCount) return null;
      return { days: newDays, list: newList, misses: misses + after.misses - missesBefore };
    };
    const firstThatFits = (fruit: PlannerRecipe) => {
      for (const meals of bases) {
        for (const slot of slots) {
          if (!fruit.mealTypes.includes(slot)) continue;
          const found = place(fruit, slot, meals);
          if (found) return found;
        }
      }
      return null;
    };

    const near = new Set([...fruitsOn(days[index - 1]), ...fruitsOn(days[index + 1])]);
    const uses = (id: string) => days.flatMap(fruitsOn).filter((used) => used === id).length;
    /** A fruit from "Foods I want" goes first until it is there often enough. */
    const isWanted = (fruit: PlannerRecipe) => Boolean(context.wantFoodIds?.includes(fruit.ingredients[0]!.foodId)) && uses(fruit.id) < WANTED_TIMES.max;
    const best = fruits
      .flatMap((fruit) => {
        const found = firstThatFits(fruit);
        return found ? [{ found, order: [near.has(fruit.id) ? 1 : 0, isWanted(fruit) ? 0 : 1, uses(fruit.id), found.list.totalCostInr], id: fruit.id }] : [];
      })
      .sort((a, b) => a.order.map((n, i) => n - b.order[i]!).find((n) => n !== 0) ?? a.id.localeCompare(b.id))[0];
    if (best) ({ days, list, misses } = best.found);
  }
  return days === first.days ? { week: first, list } : { week: withDays(first, days, misses, context.profile), list };
}

/**
 * `balanceWeek` for a week with added fruit. The calories of the week come before fruit: when they stay more than 3% away, the
 * week from before the fruit (`withoutFruit`, with the portions it had then) is balanced. If that comes closer it is used, with
 * the fruit that still fits.
 */
export async function balanceWeekWithFruit(first: BuiltWeek, withoutFruit: BuiltWeek, context: WeekContext, options: BalanceOptions): Promise<BalancedWeek> {
  const balanced = await balanceWeek(first, context, options);
  if (balanced.stoppedBy === null || first === withoutFruit) return balanced;

  const plain = await balanceWeek(withoutFruit, context, options);
  const gap = (week: BuiltWeek) => Math.abs(weekCalorieGap(week.days, context.targets.calories));
  const failed = (week: BuiltWeek) => week.days.filter((d) => !d.checkPassed).length;
  if (gap(plain.week) >= gap(balanced.week) || failed(plain.week) > failed(balanced.week)) return balanced;
  return { ...plain, ...addFruit(plain.week, context, { ...options, keepAverage: true }), tries: balanced.tries + plain.tries };
}
