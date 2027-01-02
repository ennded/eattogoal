import { mixesCurdAndPulse } from '../nutrition/curdAndPulse.js';
import { mealSplit } from '../nutrition/mealSplit.js';
import type { MealType } from '../schemas/enums.js';
import { BUDGET_WARNING, SLOTS, isDayNumberWarning, portionsFor, reviewItems, scoreContextFor, type DayContext, type PlannedMealItem } from './buildDay.js';
import { eatenRecipeSet, summarizeWeek, type WeekDay, type WeekMeal, type WeekSummary } from './buildWeek.js';
import { DRINK_SLOTS, JUICE_GLASS_GRAMS, isDrink, juiceGrams } from './drinks.js';
import { dietFits, rejectReason, slotCalorieShare } from './filter.js';
import { isOtherVersion, mealName, recipeOfMeal } from './pairMeal.js';
import { isPlainFruit } from './plainFruit.js';
import { portionAt, portionOptions, type FittedPortion } from './portion.js';
import { mainProteinSource } from './proteinSource.js';
import { scoreRecipe } from './score.js';
import { hasSoya, soyaProblems } from './soya.js';
import type { MealRef, PlanContext } from './swapMeal.js';
import type { PlannerRecipe } from './types.js';

// Changing ONE dish of a planned day by hand. The other dishes, their portions and the protein sides stay as they are.

/** Most extra dishes the user may add to one meal. */
export const MAX_ADDED_PER_MEAL = 2;

/** swap: in place of the planned dish of the meal. add: next to it. */
export type DishChange = 'swap' | 'add';

/** Why a dish can never be chosen here. Missing a target is not in this list: that is a warning. */
export type DishBlock = 'allergen' | 'diet' | 'avoided_ingredient' | 'never' | 'in_meal' | 'meal_full' | 'same_dish' | 'drink_slot' | 'juice_limit';

export interface DishOption {
  recipe: PlannerRecipe;
  fitted: FittedPortion;
  /** null: the dish may be chosen. */
  blocked: DishBlock | null;
  /** The day with this dish. */
  day: WeekDay;
  /** How far that day is from its targets (0 = meets them all). */
  misses: number;
  belowFloor: boolean;
  /** The week would have more soya than `SOYA_LIMITS`, and has not now. */
  tooMuchSoya: boolean;
  /** The day passes its checks with this dish only when its added fruit goes, so `day` has no added fruit. */
  withoutFruit: boolean;
  score: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const recipeIdsOf = (day: WeekDay | undefined) => (day?.meals ?? []).filter((m) => m.kind === 'recipe').map((m) => m.recipeId!);
/** A plain fruit next to a meal: added by the planner, or by the user. */
export const isAddedFruit = (meal: WeekMeal, context: PlanContext): boolean =>
  meal.isAdded === true && !meal.isOwn && isPlainFruit(context.recipes.find((r) => r.id === meal.recipeId) ?? { ingredients: [] }, context.foods);
const isPlanned = (meal: WeekMeal) => meal.kind !== 'side' && !meal.isAdded;

/** What the rest of the week says about one day: recent meals, protein sources, and the dishes that would repeat. */
export function weekAround(days: WeekDay[], index: number, context: PlanContext) {
  const recipesById = new Map(context.recipes.map((r) => [r.id, r]));
  const used = new Map<string, number>();
  for (const id of days.flatMap(recipeIdsOf)) used.set(id, (used.get(id) ?? 0) + 1);

  const { now } = context;
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const offset = Math.round((Date.parse(`${days[index]!.date}T00:00:00Z`) - today) / DAY_MS);
  const earlier = days.slice(0, index);
  return {
    /** How often each recipe is used this week. */
    used,
    /** Recipes of the day before and the day after. */
    neighbours: [...recipeIdsOf(days[index - 1]), ...recipeIdsOf(days[index + 1])],
    recentMeals: [
      ...(context.recentMeals ?? []).map((m) => ({ recipeId: m.recipeId, daysAgo: m.daysAgo + offset })),
      ...earlier.flatMap((d, i) => recipeIdsOf(d).map((recipeId) => ({ recipeId, daysAgo: index - i }))),
    ],
    proteinSourcesThisWeek: earlier
      .flatMap(recipeIdsOf)
      .flatMap((id) => recipesById.get(id) ?? [])
      .map((r) => mainProteinSource(r, context.foods)),
  };
}

/** Jain: curd in one dish and dal, besan or soya in another dish of the same meal. */
export function mealClashes(meals: Pick<WeekMeal, 'kind' | 'recipeId' | 'sides'>[], context: PlanContext): boolean {
  if (context.profile.dietType !== 'jain') return false;
  const foodIds = meals.flatMap((meal) => {
    if (meal.kind === 'side') return [meal.recipeId!];
    return recipeOfMeal(meal, context)?.ingredients.map((i) => i.foodId) ?? [];
  });
  return mixesCurdAndPulse(foodIds.flatMap((id) => context.foods[id] ?? []));
}

/** The day builder's view of this day. A dish the user picks may be one they disliked a while ago, so that is not a miss. */
export const dayContext = (context: PlanContext, day: WeekDay): DayContext => ({
  ...context,
  profile: { ...context.profile, dislikes: [] },
  treatSlots: SLOTS.filter((slot) => day.meals.some((m) => m.slot === slot && m.isTreat)),
});

/** The day with other meals: totals, checks and warnings are worked out again. */
export function withMeals(context: PlanContext, day: WeekDay, meals: WeekMeal[]): { day: WeekDay; misses: number } {
  const items: PlannedMealItem[] = meals.flatMap((m) => (m.kind === 'treat' ? [] : [{ ...m, kind: m.kind, recipeId: m.recipeId! }]));
  const { misses, warnings, ...numbers } = reviewItems(dayContext(context, day), items, day.warnings.includes(BUDGET_WARNING));
  return { day: { ...day, meals, ...numbers, warnings: [...day.warnings.filter((w) => !isDayNumberWarning(w)), ...warnings] }, misses };
}

export function toMeal(recipe: PlannerRecipe, slot: MealType, fitted: FittedPortion, isNewRecipe: boolean, added: boolean): WeekMeal {
  return { slot, kind: 'recipe', recipeId: recipe.id, ...(recipe.isOwn ? { isOwn: true } : {}), ...(recipe.sides ? { sides: recipe.sides } : {}), name: mealName(recipe, fitted.portion), ...fitted, isNewRecipe, isTreat: false, isPinned: false, ...(added ? { isAdded: true } : {}) };
}

/** The meals of the day with the dish in its place. Added dishes come last in their meal. */
function placeDish(meals: WeekMeal[], dish: WeekMeal): WeekMeal[] {
  if (!dish.isAdded) return meals.map((m) => (m.slot === dish.slot && isPlanned(m) ? dish : m));
  return SLOTS.flatMap((slot) => [...meals.filter((m) => m.slot === slot), ...(slot === dish.slot ? [dish] : [])]);
}

/** The week already has the other version of this dish, such as "Rajma Chawal" for "Rajma". */
export function hasOtherVersion(days: WeekDay[], context: PlanContext, recipe: PlannerRecipe): boolean {
  const planned = new Set(days.flatMap(recipeIdsOf));
  return recipe.sameDish !== undefined && context.recipes.some((r) => planned.has(r.id) && isOtherVersion(r, recipe));
}

/** Grams of fruit juice in these meals, also from the user's own dishes. */
function juiceOfMeals(meals: WeekMeal[], context: PlanContext): number {
  return meals.reduce((sum, m) => {
    const recipe = m.kind === 'recipe' ? recipeOfMeal(m, context) : undefined;
    return recipe ? sum + juiceGrams(recipe, context.foods) * m.portion : sum;
  }, 0);
}

function blockOf(recipe: PlannerRecipe, ref: MealRef, change: DishChange, days: WeekDay[], day: WeekDay, newMeals: WeekMeal[], context: PlanContext): DishBlock | null {
  const { profile } = context;
  if (recipe.allergens.some((a) => profile.allergens.includes(a))) return 'allergen';
  if (!dietFits(recipe, profile)) return 'diet';
  if (recipe.ingredients.some((i) => profile.avoidFoodIds.includes(i.foodId))) return 'avoided_ingredient';
  if (profile.neverRecipeIds.includes(recipe.id)) return 'never';
  const now = day.meals.filter((m) => m.slot === ref.slot);
  if (now.some((m) => m.recipeId === recipe.id)) return 'in_meal';
  if (isDrink(recipe, context.foods) && !DRINK_SLOTS.includes(ref.slot)) return 'drink_slot';
  if (juiceGrams(recipe, context.foods) > 0 && juiceOfMeals(newMeals, context) > JUICE_GLASS_GRAMS + 0.5) return 'juice_limit';
  if (change === 'add' && now.filter((m) => m.isAdded).length >= MAX_ADDED_PER_MEAL) return 'meal_full';
  if (mealClashes(newMeals.filter((m) => m.slot === ref.slot), context)) return 'diet';
  return hasOtherVersion(days, context, recipe) ? 'same_dish' : null;
}

/**
 * What each recipe would do to this day, best first and blocked ones last. An added dish is one serving. A swapped dish gets
 * the portion that keeps the day closest to its targets (an own dish of the user: `ownPortion`, the user's choice), and takes the added fruit out when the day passes only that way. Empty when there is no such day, or no planned dish to swap.
 */
export function dishOptions(days: WeekDay[], context: PlanContext, ref: MealRef, change: DishChange, recipes = context.recipes, ownPortion = 1): DishOption[] {
  const index = days.findIndex((d) => d.date === ref.date);
  const day = days[index];
  if (!day) return [];
  if (change === 'swap' && !day.meals.some((m) => m.slot === ref.slot && m.kind === 'recipe' && !m.isAdded)) return [];

  const inSlot = (recipe: PlannerRecipe) => recipe.mealTypes.includes(ref.slot);
  const candidates = recipes
    .filter((r) => r.status === 'approved' && !r.hidden && (change === 'add' || inSlot(r)))
    .map((r) => (change === 'add' ? (r.plain ?? r) : r)); // an added dish comes without sides: the meal has them
  const forDay = dayContext(context, day);
  const { recentMeals, proteinSourcesThisWeek } = weekAround(days, index, context);
  const staying = day.meals.filter((m) => m.kind === 'recipe' && !(change === 'swap' && m.slot === ref.slot && !m.isAdded));
  const sourcesToday = staying.flatMap((m) => context.recipes.find((r) => r.id === m.recipeId) ?? []).map((r) => mainProteinSource(r, context.foods));
  const scoring = scoreContextFor({ ...forDay, recentMeals, proteinSourcesThisWeek }, ref.slot, candidates, sourcesToday);
  const mayGo = (m: WeekMeal) => change === 'swap' && !context.fruitStaysIn?.includes(m.slot) && isAddedFruit(m, context);
  const slotKcal = mealSplit(context.targets)[ref.slot].calories;
  const eaten = eatenRecipeSet(context);
  const soyaBefore = soyaProblems(days, context.recipes, context.foods);

  return candidates
    .map((recipe): DishOption => {
      const small = portionsFor(forDay, ref.slot, recipe);
      const portions = recipe.isOwn ? [portionAt(recipe, ownPortion, context.foods)] : change === 'add' || juiceGrams(recipe, context.foods) > 0 ? [portionAt(recipe, 1, context.foods)] : small.length > 0 ? small : portionOptions(recipe, context.foods).slice(0, 1);
      const isNew = !recipe.isOwn && eaten.size > 0 && !eaten.has(recipe.id);
      const best = portions
        .map((fitted) => {
          const meals = placeDish(day.meals, toMeal(recipe, ref.slot, fitted, isNew, change === 'add'));
          const whole = withMeals(context, day, meals);
          const free = !whole.day.checkPassed && meals.some(mayGo) ? withMeals(context, day, meals.filter((m) => !mayGo(m))) : null;
          const withoutFruit = free?.day.checkPassed === true;
          const result = withoutFruit ? free! : whole;
          return { fitted, ...result, withoutFruit, belowFloor: result.day.failedRules.includes('floor'), gap: Math.abs(fitted.kcal - slotKcal) };
        })
        .sort((a, b) => Number(a.belowFloor) - Number(b.belowFloor) || a.misses - b.misses || Number(a.withoutFruit) - Number(b.withoutFruit) || a.gap - b.gap)[0]!;
      const newDays = days.map((d, i) => (i === index ? best.day : d));
      return {
        recipe,
        fitted: best.fitted,
        blocked: blockOf(recipe, ref, change, days, day, best.day.meals, context),
        day: best.day,
        misses: best.misses,
        belowFloor: best.belowFloor,
        withoutFruit: best.withoutFruit,
        tooMuchSoya: hasSoya(recipe) && soyaProblems(newDays, context.recipes, context.foods).some((problem) => !soyaBefore.includes(problem)),
        score: scoreRecipe(recipe, scoring).score,
      };
    })
    .sort(
      (a, b) =>
        Number(a.blocked !== null) - Number(b.blocked !== null) ||
        Number(inSlot(b.recipe)) - Number(inSlot(a.recipe)) ||
        Number(a.belowFloor) - Number(b.belowFloor) ||
        Number(a.tooMuchSoya) - Number(b.tooMuchSoya) ||
        a.misses - b.misses ||
        Number(a.withoutFruit) - Number(b.withoutFruit) ||
        b.score - a.score ||
        a.recipe.id.localeCompare(b.recipe.id),
    );
}

/**
 * The best other dish for a one-tap swap when the rest of the day has to stay. Same rules as `swapMeal`: nothing blocked,
 * nothing from `exclude`, at most twice a week, no soya over the limits, and never a day below the lowest calories.
 * null: nothing fits.
 */
export function bestInPlace(days: WeekDay[], context: PlanContext, ref: MealRef, exclude: string[]): WeekDay | null {
  const index = days.findIndex((d) => d.date === ref.date);
  const { used } = weekAround(days, index, context);
  const out = new Set([...exclude, ...recipeIdsOf(days[index])]);
  const liked = new Set(context.likedRecipeIds ?? []);
  const options = dishOptions(days, context, ref, 'swap').filter((o) => !o.blocked && !o.belowFloor && !o.tooMuchSoya && !out.has(o.recipe.id) && !isPlainFruit(o.recipe, context.foods));
  const slotShare = slotCalorieShare(mealSplit(context.targets), ref.slot);
  // On a day with added fruit: first the dishes that pass with it, then the ones that pass without it.
  const hasFruit = days[index]!.meals.some((m) => isAddedFruit(m, context));
  const groups = hasFruit ? [options.filter((o) => o.day.checkPassed && !o.withoutFruit), options.filter((o) => o.day.checkPassed), options] : [options];
  // In each group: inside the budget and not used yet this week, then used once, then over the budget.
  for (const group of groups) for (const [ignoreBudget, strict] of [[false, true], [false, false], [true, true], [true, false]] as const) {
    const found = group.find(
      ({ recipe }) =>
        rejectReason(recipe, context.profile, ref.slot, { now: context.now, slotCalorieShare: slotShare, ignoreBudget }) === null &&
        (used.get(recipe.id) ?? 0) < (strict && !liked.has(recipe.id) ? 1 : 2),
    );
    if (found) return found.day;
  }
  return null;
}

export type ChangeResult =
  | { ok: true; days: WeekDay[]; summary: WeekSummary; replacedRecipeId: string | null }
  /** no_meal: nothing there. treat: a treat meal has no dish to swap. no_dish: not a dish that can be chosen here. */
  | { ok: false; reason: 'no_meal' | 'treat' | 'no_dish' | DishBlock };

function changed(days: WeekDay[], context: PlanContext, newDay: WeekDay, replacedRecipeId: string | null): ChangeResult {
  const newDays = days.map((d) => (d.date === newDay.date ? newDay : d));
  return { ok: true, days: newDays, summary: summarizeWeek(newDays, context.profile), replacedRecipeId };
}

/**
 * Puts the dish the user picked in the meal: in place of the planned dish, or next to it. Only `DishBlock` stops it.
 * `ownPortion` counts for an own dish only: a recipe of ours keeps its normal portions.
 */
export function changeDish(days: WeekDay[], context: PlanContext, ref: MealRef, recipeId: string, change: DishChange, ownPortion = 1): ChangeResult {
  const day = days.find((d) => d.date === ref.date);
  if (!day) return { ok: false, reason: 'no_meal' };
  const current = day.meals.find((m) => m.slot === ref.slot && isPlanned(m));
  if (change === 'swap' && !current) return { ok: false, reason: 'no_meal' };
  if (change === 'swap' && current!.kind === 'treat') return { ok: false, reason: 'treat' };
  const option = dishOptions(days, context, ref, change, context.recipes.filter((r) => r.id === recipeId), ownPortion)[0];
  if (!option) return { ok: false, reason: 'no_dish' };
  if (option.blocked) return { ok: false, reason: option.blocked };
  return changed(days, context, option.day, change === 'swap' ? current!.recipeId : null);
}

/**
 * Takes out a protein side, for example curd that is not safe for the user any more. Everything else of the day stays as it
 * is. Whether the side may go is up to the caller.
 */
export function removeSide(days: WeekDay[], context: PlanContext, ref: MealRef, foodId: string): ChangeResult {
  const day = days.find((d) => d.date === ref.date);
  const isIt = (m: WeekMeal) => m.slot === ref.slot && m.kind === 'side' && m.recipeId === foodId;
  if (!day?.meals.some(isIt)) return { ok: false, reason: 'no_meal' };
  return changed(days, context, withMeals(context, day, day.meals.filter((m) => !isIt(m))).day, null);
}

/** Takes out a dish the user added. The planned dishes of the day cannot be removed. */
export function removeDish(days: WeekDay[], context: PlanContext, ref: MealRef, recipeId: string): ChangeResult {
  const day = days.find((d) => d.date === ref.date);
  const isIt = (m: WeekMeal) => m.slot === ref.slot && m.isAdded === true && m.recipeId === recipeId;
  if (!day?.meals.some(isIt)) return { ok: false, reason: 'no_meal' };
  return changed(days, context, withMeals(context, day, day.meals.filter((m) => !isIt(m))).day, null);
}
