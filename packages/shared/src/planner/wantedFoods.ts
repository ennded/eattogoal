import type { MealType } from '../schemas/enums.js';
import { PROTEIN_SHORT_WARNING, SLOTS } from './buildDay.js';
import { WEEK_DAYS, type BuiltWeek, type WeekContext, type WeekDay, type WeekPin } from './buildWeek.js';
import { weekCalorieGap, WEEK_CALORIE_TOLERANCE } from './balanceWeek.js';
import { rejectReason } from './filter.js';
import { isOtherVersion } from './pairMeal.js';
import { isPlainFruit } from './plainFruit.js';
import { portionOptions } from './portion.js';
import { SOYA_LIMITS, hasSoya, soyaPortionFits, soyaProblems } from './soya.js';
import type { PlannerRecipe, Rng } from './types.js';

// "Foods I want": dishes with a picked food get a place in the week like a pinned meal, so the budget and calorie steps
// keep them. A week with them is only used when it is as good as the week without them (see `makeWeek`).

/** Most foods on the "Foods I want" list. */
export const MAX_WANTED_FOODS = 5;
/** A picked food comes this often in a week, when it fits. */
export const WANTED_TIMES = { min: 2, aim: 3, max: 4 } as const;
/** A food in more than this share of the dishes (onion, rice) may come more often: it is everyday food, not a wish. */
const EVERYDAY_SHARE = 0.15;
/** A dish has the food when it has at least this share of what the fullest dish has. 2 g of oats is not "oats". */
const REAL_AMOUNT = 0.25;

/**
 * Why a picked food is not in the week at least twice.
 * - safety: it, or every dish with it, is against the diet, an allergy or the "I avoid" list.
 * - no_dish: there is no dish with it that the user may get. soya: the soya limits. room: no free meal for it.
 * - budget: the groceries would cost too much. targets: the week would miss its calories or macros.
 */
export type WantedMiss = 'safety' | 'no_dish' | 'soya' | 'room' | 'budget' | 'targets';

export interface WantedResult {
  foodId: string;
  /** Meals of the week with this food. */
  times: number;
  /** null: it is there at least twice. */
  why: WantedMiss | null;
}

const WHY_TEXT: Record<WantedMiss, string> = {
  safety: 'it does not fit your diet, allergies or foods to avoid',
  no_dish: 'we have no dish with it that fits you',
  soya: 'the week would have too much soya',
  room: 'there was no good place for it',
  budget: 'the groceries would go over your budget',
  targets: 'the week would miss your daily targets',
};

/** One short line for the plan. */
export const wantedLine = (name: string, { times, why }: Pick<WantedResult, 'times' | 'why'>): string | null =>
  why === null ? null : `${name} ${times === 0 ? 'did not fit this week' : 'fits only once this week'}: ${WHY_TEXT[why]}.`;

/** The recipes that count as having this food. */
export function dishesWith(foodId: string, recipes: readonly PlannerRecipe[]): PlannerRecipe[] {
  const grams = (r: PlannerRecipe) => r.ingredients.reduce((sum, i) => sum + (i.foodId === foodId ? i.rawGrams : 0), 0);
  const most = recipes.reduce((max, r) => Math.max(max, grams(r)), 0);
  return most === 0 ? [] : recipes.filter((r) => grams(r) >= most * REAL_AMOUNT);
}

export function timesInWeek(foodId: string, days: readonly WeekDay[], recipes: readonly PlannerRecipe[]): number {
  const ids = new Set(dishesWith(foodId, recipes).map((r) => r.id));
  return days.reduce((sum, day) => sum + day.meals.filter((m) => m.kind === 'recipe' && ids.has(m.recipeId!)).length, 0);
}

/** True when this week is fine for the food as it is. */
export function isOftenEnough(foodId: string, times: number, recipes: readonly PlannerRecipe[]): boolean {
  return times >= WANTED_TIMES.min && (times <= WANTED_TIMES.max || dishesWith(foodId, recipes).length > recipes.length * EVERYDAY_SHARE);
}

type RulesContext = Pick<WeekContext, 'recipes' | 'profile' | 'now'>;
const slotsFor = (recipe: PlannerRecipe, context: RulesContext) =>
  SLOTS.filter((slot) => rejectReason(recipe, { ...context.profile, budgetByList: true }, slot, { now: context.now, slotCalorieShare: 1 }) === null);

/** Why there is no dish at all for this food, or null when there is one. */
export function noDishReason(foodId: string, context: RulesContext): WantedMiss | null {
  if (context.profile.avoidFoodIds.includes(foodId)) return 'safety';
  const dishes = dishesWith(foodId, context.recipes).filter((r) => !r.byHandOnly);
  if (dishes.some((r) => slotsFor(r, context).length > 0)) return null;
  const unsafe = dishes.some((r) => r.mealTypes.some((slot) => ['diet', 'allergen', 'avoided_ingredient'].includes(rejectReason(r, context.profile, slot, { now: context.now, slotCalorieShare: 1, ignoreBudget: true }) ?? '')));
  return unsafe ? 'safety' : 'no_dish';
}

const weekdayOfStart = (weekStart: string) => (new Date(`${weekStart}T00:00:00Z`).getUTCDay() + 6) % 7;

/**
 * A weekday and meal for dishes with these foods, `times` for each food. The same food is not twice on one day, a dish comes at
 * most twice and never on days next to each other, and the soya limits hold. Plain fruit is left to `addFruit`.
 * `short`: the foods that got fewer than two places, and why.
 */
export function placeWanted(foodIds: readonly string[], times: number, context: WeekContext, rng: Rng): { pins: WeekPin[]; short: Map<string, WantedMiss> } {
  const first = weekdayOfStart(context.weekStart);
  const byId = new Map(context.recipes.map((r) => [r.id, r]));
  interface Place { day: number; slot: MealType; recipe: PlannerRecipe }
  const places: Place[] = (context.pins ?? []).flatMap((pin) => {
    const recipe = byId.get(pin.recipeId);
    return recipe ? [{ day: (pin.weekday - first + 7) % 7, slot: pin.slot, recipe }] : [];
  });
  const pins: WeekPin[] = [];
  const short = new Map<string, WantedMiss>();

  const soyaFits = ({ day, slot, recipe }: Place) => {
    if (!hasSoya(recipe)) return true;
    const soya = places.filter((p) => hasSoya(p.recipe));
    const same = soya.filter((p) => p.day === day && (p.slot === 'snack') === (slot === 'snack')).length;
    if (same >= (slot === 'snack' ? SOYA_LIMITS.maxSnacksPerDay : SOYA_LIMITS.maxMainMealsPerDay)) return false;
    if (new Set([...soya.map((p) => p.day), day]).size > SOYA_LIMITS.maxDaysPerWeek) return false;
    return slot !== 'snack' || portionOptions(recipe, context.foods).some((o) => soyaPortionFits(recipe, slot, o.portion, context.foods));
  };

  for (const foodId of foodIds) {
    const all = dishesWith(foodId, context.recipes);
    const ids = new Set(all.map((r) => r.id));
    const options = all.filter((r) => !isPlainFruit(r, context.foods)).flatMap((recipe) => slotsFor(recipe, context).map((slot) => ({ recipe, slot })));
    const withFood = () => places.filter((p) => ids.has(p.recipe.id));
    let soyaInTheWay = false;
    while (withFood().length < times) {
      const free: { place: Place; cost: number }[] = [];
      for (const { recipe, slot } of options) {
        const uses = places.filter((p) => p.recipe.id === recipe.id);
        if (uses.length >= 2 || places.some((p) => isOtherVersion(p.recipe, recipe))) continue;
        for (let day = 0; day < WEEK_DAYS; day++) {
          if (places.some((p) => p.day === day && p.slot === slot) || uses.some((p) => Math.abs(p.day - day) <= 1)) continue;
          const gaps = withFood().map((p) => Math.abs(p.day - day));
          if (gaps.includes(0)) continue;
          const place = { day, slot, recipe };
          if (!soyaFits(place)) {
            soyaInTheWay = true;
            continue;
          }
          free.push({ place, cost: 3 * uses.length + 2 * places.filter((p) => p.day === day).length + (gaps.includes(1) ? 4 : 0) + rng() });
        }
      }
      const best = free.sort((a, b) => a.cost - b.cost)[0]?.place;
      if (!best) break;
      places.push(best);
      pins.push({ recipeId: best.recipe.id, weekday: (first + best.day) % 7, slot: best.slot });
    }
    // A food that is only eaten as plain fruit gets its place in `addFruit`.
    if (options.length > 0 && withFood().length < WANTED_TIMES.min) short.set(foodId, soyaInTheWay ? 'soya' : 'room');
  }
  return { pins, short };
}

/** The context for a week with these pins: the other dishes with these foods stay out, so a food does not come too often. */
export function contextWith(pins: readonly WeekPin[], foodIds: readonly string[], context: WeekContext): WeekContext {
  const pinned = new Set([...pins, ...(context.pins ?? [])].map((p) => p.recipeId));
  const out = new Set(foodIds.flatMap((id) => dishesWith(id, context.recipes)).filter((r) => !isPlainFruit(r, context.foods)).map((r) => r.id));
  return {
    ...context,
    wantFoodIds: [...foodIds],
    pins: [...(context.pins ?? []), ...pins],
    recipes: context.recipes.filter((r) => pinned.has(r.id) || (!out.has(r.id) && !r.onlyIfPicked)),
  };
}

const failing = (week: BuiltWeek) => week.days.filter((d) => !d.checkPassed).length;
const shortDays = (week: BuiltWeek) => week.days.filter((d) => d.warnings.includes(PROTEIN_SHORT_WARNING)).length;
const meals = (week: BuiltWeek) => week.days.reduce((sum, d) => sum + SLOTS.filter((slot) => d.meals.some((m) => m.slot === slot && m.kind !== 'side')).length, 0);

/** What is worse in the week with picked foods than in the one without them. null: nothing. */
export function worseThan(plain: { week: BuiltWeek; listInr: number }, wanted: { week: BuiltWeek; listInr: number }, context: WeekContext): 'budget' | 'targets' | 'soya' | null {
  if (wanted.listInr > Math.max(context.profile.weeklyBudgetInr, plain.listInr)) return 'budget';
  const gap = (week: BuiltWeek) => Math.abs(weekCalorieGap(week.days, context.targets.calories));
  if (
    failing(wanted.week) > failing(plain.week) ||
    shortDays(wanted.week) > shortDays(plain.week) ||
    wanted.week.misses > plain.week.misses + 1e-6 ||
    meals(wanted.week) < meals(plain.week) ||
    gap(wanted.week) > Math.max(WEEK_CALORIE_TOLERANCE, gap(plain.week)) + 1e-6
  ) {
    return 'targets';
  }
  return soyaProblems(wanted.week.days, context.recipes, context.foods).length > soyaProblems(plain.week.days, context.recipes, context.foods).length ? 'soya' : null;
}

const PIN_NOTE = /^(Pinned |Two pins |A recipe is pinned )| is pinned \d+ times/;

/** The user did not pin these dishes, so they are not shown as pinned, and notes about such pins go. */
export function withoutOurPins(week: BuiltWeek, plain: BuiltWeek, userPins: readonly WeekPin[]): BuiltWeek {
  const isUsers = (day: WeekDay, slot: MealType, recipeId: string | null) => userPins.some((p) => p.weekday === day.weekday && p.slot === slot && p.recipeId === recipeId);
  return {
    ...week,
    days: week.days.map((day) => ({ ...day, meals: day.meals.map((m) => (m.isPinned && !isUsers(day, m.slot, m.recipeId) ? { ...m, isPinned: false } : m)) })),
    warnings: week.warnings.filter((text) => !PIN_NOTE.test(text) || plain.warnings.includes(text)),
  };
}
