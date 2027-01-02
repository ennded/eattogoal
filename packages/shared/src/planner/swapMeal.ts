import type { MealType } from '../schemas/enums.js';
import { buildDay, SLOTS, type BuiltDay } from './buildDay.js';
import { eatenRecipeSet, summarizeWeek, toWeekDay, type WeekContext, type WeekDay, type WeekMeal, type WeekSummary } from './buildWeek.js';
import { bestInPlace, hasOtherVersion, isAddedFruit, mealClashes, weekAround, withMeals } from './changeDay.js';
import { rejectReason, sideFits } from './filter.js';
import { recipeOfMeal } from './pairMeal.js';
import { isPlainFruit } from './plainFruit.js';
import { SOYA_LIMITS, hasSoya } from './soya.js';
import type { PlannerRecipe } from './types.js';

/** If the best replacement leaves the day off target, up to this many replacements are tried. */
export const MAX_SWAP_TRIES = 5;

/** What the planner knows about the user, without the parts that only matter when a new week is built. */
export type PlanContext = Omit<WeekContext, 'weekStart' | 'pins' | 'treatMealsPerWeek'> & {
  /** Meals whose added fruit a swap may never take out, such as a meal of today that is over. */
  fruitStaysIn?: readonly MealType[];
};

/** Points at one meal of a plan. */
export interface MealRef {
  /** YYYY-MM-DD */
  date: string;
  slot: MealType;
}

/**
 * The meals that may no longer be served to this user: recipe not approved any more, or against the diet, an allergy,
 * the "I avoid" list or a "never". Protein sides follow the same diet, allergy and "I avoid" rules.
 * Budget and the 42-day dislike pause do not make a plan invalid. A dish the user added may be in any meal. `skip` leaves
 * out the recipe that is being swapped, or with `addedRecipeId` the added dish that is being removed.
 */
export function findOutdatedMeals(days: WeekDay[], context: PlanContext, skip?: MealRef & { addedRecipeId?: string }): MealRef[] {
  const sides = new Map((context.sides ?? []).map((s) => [s.id, s]));
  const outdated: MealRef[] = [];
  for (const day of days) {
    for (const meal of day.meals) {
      if (meal.kind === 'treat') continue;
      let ok: boolean;
      if (meal.kind === 'side') {
        const side = sides.get(meal.recipeId!);
        ok = side !== undefined && sideFits(side, context.profile);
      } else {
        const skipped = skip && skip.date === day.date && skip.slot === meal.slot;
        if (skipped && (meal.isAdded ? skip.addedRecipeId === meal.recipeId : !skip.addedRecipeId)) continue;
        const recipe = recipeOfMeal(meal, context);
        const profile = { ...context.profile, dislikes: [] };
        ok = recipe !== undefined && rejectReason(recipe, profile, meal.isAdded ? recipe.mealTypes[0]! : meal.slot, { now: context.now, slotCalorieShare: 1, ignoreBudget: true, allowHidden: true, allowOwn: true }) === null;
      }
      if (!ok) outdated.push({ date: day.date, slot: meal.slot });
    }
    // Two dishes in one meal that a Jain user does not eat together. Only an added dish can cause it.
    for (const slot of SLOTS) {
      const skipped = skip?.date === day.date && skip.slot === slot;
      const meals = day.meals.filter((m) => m.slot === slot);
      if (!skipped && meals.some((m) => m.isAdded) && mealClashes(meals, context)) outdated.push({ date: day.date, slot });
    }
  }
  return outdated;
}

export type SwapResult =
  | { ok: true; days: WeekDay[]; summary: WeekSummary; replacedRecipeId: string }
  /** no_meal: nothing to swap there. treat: a treat meal has no recipe. no_option: nothing else fits. */
  | { ok: false; reason: 'no_meal' | 'treat' | 'no_option' };

const recipeIdsOf = (day: WeekDay | undefined) => (day?.meals ?? []).filter((m) => m.kind === 'recipe').map((m) => m.recipeId!);

/**
 * Replaces one recipe of a week with the best-scored other recipe, and computes the day and week numbers again.
 * - The other meals of the day stay, with the same portions. Only when no replacement meets the targets that way may
 *   their portions change. Protein sides may change, so the day still reaches its protein.
 * - It never uses a recipe of the day before or after, or one in `swappedAwayIds`, and keeps to 2 times a week.
 * - It never adds soya or tofu above `SOYA_LIMITS`, and never leaves the day below the lowest safe calories.
 * - Each dish is judged by the whole day with its added fruit. The fruit goes only when no dish passes the checks with it, and
 *   one does without it. A fruit that is gone is never added again.
 * - On a day with another added dish or an own dish of the user, or with `onlyThisMeal`, only the asked meal changes (see `bestInPlace`).
 * - All hard rules of the planner apply. Only the budget may be relaxed, with a warning (see `buildDay`).
 * Without `onlyThisMeal`, every recipe of the day (except the swapped one) must be in `context.recipes`: check with `findOutdatedMeals` first.
 */
export function swapMeal(days: WeekDay[], context: PlanContext, ref: MealRef, swappedAwayIds: string[] = [], onlyThisMeal = false): SwapResult {
  const index = days.findIndex((d) => d.date === ref.date);
  const day = days[index];
  const current = day?.meals.find((m) => m.slot === ref.slot && m.kind !== 'side' && !m.isAdded);
  if (!day || !current) return { ok: false, reason: 'no_meal' };
  if (current.kind === 'treat') return { ok: false, reason: 'treat' };

  const { used, neighbours, recentMeals, proteinSourcesThisWeek } = weekAround(days, index, context);
  const exclude = [current.recipeId!, ...swappedAwayIds, ...neighbours];
  const inPlace = (): SwapResult => {
    const newDay = bestInPlace(days, context, ref, exclude);
    return newDay ? withDay(newDay) : { ok: false, reason: 'no_option' };
  };
  const withDay = (newDay: WeekDay): SwapResult => {
    const newDays = days.map((d, i) => (i === index ? newDay : d));
    return { ok: true, days: newDays, summary: summarizeWeek(newDays, context.profile), replacedRecipeId: current.recipeId! };
  };
  const recipesById = new Map(context.recipes.map((r) => [r.id, r]));
  const added = day.meals.filter((m) => m.isAdded);
  // The day builder knows one dish for each meal, so it would lose the added one. Only a fruit can be kept apart from it.
  // It may also change the portions of the other dishes, and the user chose the portion of an own dish.
  if (onlyThisMeal || day.meals.some((m) => m.isOwn && m.slot !== ref.slot) || !added.every((m) => isAddedFruit(m, context))) return inPlace();
  const forced: Partial<Record<MealType, PlannerRecipe>> = {};
  const portions: Partial<Record<MealType, number>> = {};
  for (const meal of day.meals) {
    if (meal.kind !== 'recipe' || meal.slot === ref.slot || meal.isAdded) continue;
    const recipe = recipeOfMeal(meal, context);
    if (!recipe) throw new RangeError(`Recipe ${meal.recipeId} of this day is not in the list`);
    forced[meal.slot] = recipe;
    portions[meal.slot] = meal.portion;
  }
  const treatSlots = SLOTS.filter((slot) => day.meals.some((m) => m.slot === slot && m.isTreat));

  const liked = new Set(context.likedRecipeIds ?? []);

  const daysWithSoya = days.filter((d, i) => i !== index && recipeIdsOf(d).some((id) => hasSoya(recipesById.get(id) ?? { allergens: [] }))).length;
  // Another meal of this day has soya already: then the day counts anyway, and `buildDay` keeps the limits per day.
  const soyaDayAllowed = daysWithSoya < SOYA_LIMITS.maxDaysPerWeek || Object.values(forced).some(hasSoya);

  const eaten = eatenRecipeSet(context);

  /** The best day with this fruit next to the dishes. Null when every dish leaves it below the lowest calories. */
  const rebuild = (fruit: WeekMeal[]): { day: WeekDay; misses: number } | null => {
    const inFruit = (pick: (m: WeekMeal) => number) => fruit.reduce((sum, m) => sum + pick(m), 0);
    const { targets } = context;
    // The dishes get what the fruit leaves of the day.
    const forDishes = {
      ...context,
      targets: { calories: targets.calories - inFruit((m) => m.kcal), protein: targets.protein - inFruit((m) => m.protein), fat: targets.fat - inFruit((m) => m.fat), carbs: targets.carbs - inFruit((m) => m.carbs) },
      calorieFloor: context.calorieFloor - inFruit((m) => m.kcal),
    };
    const wholeDay = (built: BuiltDay) => {
      const dishes = toWeekDay(built, {
        date: day.date,
        weekday: day.weekday,
        isNewRecipe: (id) => day.meals.find((m) => m.recipeId === id)?.isNewRecipe ?? (eaten.size > 0 && !eaten.has(id)),
        isPinned: (slot, id) => day.meals.some((m) => m.slot === slot && m.recipeId === id && m.isPinned),
      });
      // The checks of the dishes alone are not enough: a fruit has calories and hardly any fat.
      return fruit.length === 0 ? { day: dishes, misses: built.misses } : withMeals(context, dishes, SLOTS.flatMap((slot) => [...dishes.meals, ...fruit].filter((m) => m.slot === slot)));
    };

    let best: { day: WeekDay; misses: number } | null = null;
    // First recipes not used yet this week (liked ones may come twice), then any recipe used once.
    // Both with the other portions as they are, and only then with other portions.
    for (const [fixedPortions, strict] of [[portions, true], [portions, false], [undefined, true], [undefined, false]] as const) {
      const pool = context.recipes.filter((r) => !hasOtherVersion(days, context, r) && !isPlainFruit(r, context.foods) && (soyaDayAllowed || !hasSoya(r)) && (used.get(r.id) ?? 0) < (strict && !liked.has(r.id) ? 1 : 2));
      const tried: string[] = [];
      while (tried.length < MAX_SWAP_TRIES) {
        const built = buildDay(
          { ...forDishes, recipes: pool, forced, fixedPortions, treatSlots, excludeRecipeIds: [...exclude, ...tried], recentMeals, proteinSourcesThisWeek },
          () => 0, // always the best score, so the same plan gives the same swap
        );
        const pick = built.meals.find((m) => m.slot === ref.slot && m.kind === 'recipe');
        if (!pick) break;
        const whole = wholeDay(built);
        if (!whole.day.failedRules.includes('floor') && (best === null || whole.misses < best.misses)) best = whole;
        if (whole.day.checkPassed) break;
        tried.push(pick.recipeId);
      }
      if (best?.day.checkPassed) break;
    }
    return best;
  };

  const kept = rebuild(added);
  if (kept?.day.checkPassed) return withDay(kept.day);
  // Every dish that was tried left the day below the lowest calories: look at all of them, one by one.
  if (added.length === 0) return kept ? withDay(kept.day) : inPlace();

  const everyDish = bestInPlace(days, { ...context, fruitStaysIn: SLOTS }, ref, exclude);
  if (everyDish?.checkPassed) return withDay(everyDish);
  // No dish passes with the fruit, so the fruit goes.
  const free = rebuild([]);
  if (free?.day.checkPassed) return withDay(free.day);
  const everyFree = bestInPlace(days, context, ref, exclude);
  if (everyFree?.checkPassed) return withDay(everyFree);
  // Nothing passes with or without it: the day closest to its targets, with the fruit when that is as close.
  const closest = [kept, free].filter((d) => d !== null).sort((a, b) => a.misses - b.misses)[0];
  return closest ? withDay(closest.day) : inPlace();
}
