import type { AddOnCard, MainGoalCard } from '../goals/schema.js';
import { checkPlan } from '../nutrition/checkPlan.js';
import { CHECK_PLAN_CALORIE_TOLERANCE_PERCENT, CHECK_PLAN_PROTEIN_MIN_PERCENT } from '../nutrition/constants.js';
import { mealSplit } from '../nutrition/mealSplit.js';
import type { MacroTargets, PlannedDay, WeekPlan } from '../nutrition/schema.js';
import type { DietType, MealType } from '../schemas/enums.js';
import { BUDGET_SLACK, dietFits, filterRecipes, isDislikeActive, slotCalorieShare } from './filter.js';
import { fitPortion, formatQuantity, type FittedPortion } from './portion.js';
import { mainProteinSource } from './proteinSource.js';
import { pickWeighted } from './rng.js';
import { averageCostPerServing, scoreRecipe, type MealEaten, type PantryStock, type ScoreContext } from './score.js';
import type { FoodLookup, PlannerProfile, PlannerRecipe, ProteinSide, ProteinSource, Rng } from './types.js';

export const SLOTS: readonly MealType[] = ['breakfast', 'lunch', 'snack', 'dinner'];
/** The planner picks from the best 5 scored recipes of a slot. */
export const TOP_CHOICES = 5;
/** After the first try, a day that fails checkPlan is built again up to this many times. */
export const MAX_RETRIES = 5;
/** Most protein sides added to one day. */
export const MAX_SIDES = 2;

export const BUDGET_WARNING = 'Some meals are a bit over your budget';

export interface DayContext {
  recipes: PlannerRecipe[];
  profile: PlannerProfile;
  /** Daily targets. The slots get their share through `mealSplit`. */
  targets: MacroTargets;
  /** Lowest calories a day may have (checkPlan rule). */
  calorieFloor: number;
  mainGoal: MainGoalCard;
  addOns: AddOnCard[];
  foods: FoodLookup;
  /** Today's date, passed in so tests are repeatable. */
  now: Date;
  likedRecipeIds?: string[];
  skippedRecipeIds?: string[];
  pantry?: PantryStock[];
  recentMeals?: MealEaten[];
  /** Simple protein sides (curd, eggs, roasted chana, milk) the planner may add if protein is short. */
  sides?: ProteinSide[];
  /** Recipes this day must not use (the week builder passes the ones used yesterday). */
  excludeRecipeIds?: string[];
  /** Recipes fixed for a slot (pins and "new to you" picks). The day builder keeps them and never swaps them. */
  forced?: Partial<Record<MealType, PlannerRecipe>>;
  /** Slots left as a treat meal: no recipe. Their calories and protein are taken out of the day's targets. */
  treatSlots?: MealType[];
  /** Main protein sources of the meals on earlier days of the week, to rotate sources. */
  proteinSourcesThisWeek?: ProteinSource[];
}

export interface PlannedMealItem {
  slot: MealType;
  kind: 'recipe' | 'side';
  recipeId: string;
  name: string;
  portion: number;
  homeMeasure: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  costInr: number;
}

export interface DayTotals {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  costInr: number;
}

export interface BuiltDay {
  meals: PlannedMealItem[];
  totals: DayTotals;
  /** Protein is at least 95% of the target (the checkPlan rule). */
  proteinMet: boolean;
  /** checkPlan found no problem. */
  checkPassed: boolean;
  /** The rules checkPlan still reports (empty when it passed). */
  failedRules: string[];
  warnings: string[];
  /** Treat slots of this day with the calories set aside for them. */
  treats: Array<{ slot: MealType; kcal: number }>;
  /** Plain sentences that explain the choices. For debugging and for the one-line reasons later. */
  reasons: string[];
  /** How many times the day was built (1 to 6). */
  attempts: number;
}

interface Pick {
  item: PlannedMealItem;
  recipe: PlannerRecipe;
  slotKcal: number;
  /** Fixed by a pin or a new-to-you pick: never swapped. */
  locked: boolean;
}

interface Attempt {
  picks: Pick[];
  sides: PlannedMealItem[];
  /** The candidate list of each slot, kept for the protein swap. */
  candidatesBySlot: Partial<Record<MealType, PlannerRecipe[]>>;
  budgetRelaxed: boolean;
  warnings: string[];
  reasons: string[];
}

const sum = (items: PlannedMealItem[], pick: (i: PlannedMealItem) => number) => items.reduce((s, i) => s + pick(i), 0);
const round1 = (n: number) => Math.round(n * 10) / 10;

function totalsOf(items: PlannedMealItem[]): DayTotals {
  return {
    kcal: Math.round(sum(items, (i) => i.kcal)),
    protein: round1(sum(items, (i) => i.protein)),
    carbs: round1(sum(items, (i) => i.carbs)),
    fat: round1(sum(items, (i) => i.fat)),
    costInr: Math.round(sum(items, (i) => i.costInr) * 100) / 100,
  };
}

function toItem(recipe: PlannerRecipe, slot: MealType, fitted: FittedPortion): PlannedMealItem {
  return {
    slot,
    kind: 'recipe',
    recipeId: recipe.id,
    name: recipe.name,
    portion: fitted.portion,
    homeMeasure: fitted.homeMeasure,
    kcal: fitted.kcal,
    protein: fitted.protein,
    carbs: fitted.carbs,
    fat: fitted.fat,
    costInr: fitted.costInr,
  };
}

/** checkPlan knows four diet types. Jain food is veg food, so Jain is checked as veg (it is stricter in the filter). */
function checkDietType(profile: PlannerProfile): DietType {
  return profile.dietType === 'jain' ? 'veg' : profile.dietType;
}

/** The day's targets after the treat slots are taken out (a treat meal is eaten outside the plan). */
function effectiveTargets(context: DayContext) {
  const split = mealSplit(context.targets);
  const treats = context.treatSlots ?? [];
  const treatKcal = treats.reduce((s, slot) => s + split[slot].calories, 0);
  const treatProtein = treats.reduce((s, slot) => s + split[slot].protein, 0);
  return {
    calories: context.targets.calories - treatKcal,
    protein: context.targets.protein - treatProtein,
    floor: Math.max(0, context.calorieFloor - treatKcal),
  };
}

function runCheck(context: DayContext, items: PlannedMealItem[], recipesById: Map<string, PlannerRecipe>, sides: ProteinSide[], budgetRelaxed: boolean): string[] {
  if (items.length === 0) return ['no_meals'];
  const totals = totalsOf(items);
  const day: PlannedDay = {
    calories: totals.kcal,
    protein: totals.protein,
    fat: totals.fat,
    meals: items.map((item) => {
      const recipe = recipesById.get(item.recipeId);
      const side = sides.find((s) => s.id === item.recipeId);
      return {
        mealType: item.slot,
        dish: {
          recipeId: item.recipeId,
          dietType: recipe?.dietType ?? side?.dietType ?? 'vegan',
          allergens: recipe?.allergens ?? side?.allergens ?? [],
          price: item.costInr,
        },
      };
    }),
  };
  const people = Math.max(1, context.profile.householdSize);
  const eff = effectiveTargets(context);
  const result = checkPlan(
    // checkPlan checks every day it is given. One day is enough here: the week builder (step 4) handles repeats across days.
    { days: [day] } as unknown as WeekPlan,
    { calories: eff.calories, floor: eff.floor, protein: eff.protein },
    {
      dietType: checkDietType(context.profile),
      allergens: context.profile.allergens,
      dislikedRecipeIds: context.profile.dislikes.filter((d) => isDislikeActive(d, context.now)).map((d) => d.recipeId),
      // checkPlan sums the day's prices and compares them with this number: one person's day budget plus 20% slack.
      weeklyBudget: (context.profile.weeklyBudgetInr / (7 * people)) * BUDGET_SLACK,
    },
  );
  // When nothing fitted the budget we already warned the user, so a budget failure is expected then.
  return budgetRelaxed ? result.failedRules.filter((rule) => rule !== 'budget') : result.failedRules;
}

function pickRecipeForSlot(
  context: DayContext,
  slot: MealType,
  candidates: PlannerRecipe[],
  proteinSourcesToday: ProteinSource[],
  rng: Rng,
  reasons: string[],
): PlannerRecipe {
  const scoreContext: ScoreContext = {
    slot,
    mainGoal: context.mainGoal,
    addOns: context.addOns,
    foodStyle: context.profile.foodStyle,
    region: context.profile.region,
    likedRecipeIds: context.likedRecipeIds ?? [],
    skippedRecipeIds: context.skippedRecipeIds ?? [],
    pantry: context.pantry,
    slotAverageCost: averageCostPerServing(candidates),
    recentMeals: context.recentMeals ?? [],
    proteinSourcesToday,
    proteinSourcesThisWeek: context.proteinSourcesThisWeek,
    foods: context.foods,
  };
  const scored = candidates
    .map((recipe) => ({ recipe, ...scoreRecipe(recipe, scoreContext) }))
    // Best first. Equal scores keep a fixed order (by id), so a seed always gives the same day.
    .sort((a, b) => b.score - a.score || a.recipe.id.localeCompare(b.recipe.id));
  const top = scored.slice(0, TOP_CHOICES);
  const lowest = top[top.length - 1]!.score;
  // Weighted randomness: a better score is more likely, but every top recipe has a chance.
  const chosen = pickWeighted(top, top.map((t) => t.score - lowest + 1), rng);
  reasons.push(`${slot}: ${chosen.recipe.name} (score ${chosen.score.toFixed(1)}; ${chosen.reasons.map((r) => `${r.factor} ${r.points >= 0 ? '+' : ''}${r.points.toFixed(1)}`).join(', ')})`);
  return chosen.recipe;
}

function buildAttempt(context: DayContext, rng: Rng): Attempt {
  const split = mealSplit(context.targets);
  const excluded = new Set(context.excludeRecipeIds ?? []);
  const treat = new Set(context.treatSlots ?? []);
  const picks: Pick[] = [];
  const warnings: string[] = [];
  const reasons: string[] = [];
  const candidatesBySlot: Attempt['candidatesBySlot'] = {};
  const proteinSourcesToday: ProteinSource[] = [];
  let budgetRelaxed = false;

  // Fixed recipes (pins, new-to-you) go in first, so the other slots can avoid their protein source.
  for (const slot of SLOTS) {
    const fixed = context.forced?.[slot];
    if (treat.has(slot) || !fixed) continue;
    picks.push({ item: toItem(fixed, slot, fitPortion(fixed, split[slot].calories)), recipe: fixed, slotKcal: split[slot].calories, locked: true });
    proteinSourcesToday.push(mainProteinSource(fixed, context.foods));
    reasons.push(`${slot}: ${fixed.name} (fixed for this slot)`);
  }

  for (const slot of SLOTS) {
    if (treat.has(slot) || context.forced?.[slot]) continue;
    const share = slotCalorieShare(split, slot);
    const usable = (list: PlannerRecipe[]) => list.filter((r) => !excluded.has(r.id) && !picks.some((p) => p.recipe.id === r.id));

    let candidates = usable(filterRecipes(context.recipes, context.profile, slot, { now: context.now, slotCalorieShare: share }));
    if (candidates.length === 0) {
      // Nothing fits the budget. Relax ONLY the budget rule (diet, allergens, "I avoid" and "never" stay on).
      candidates = usable(filterRecipes(context.recipes, context.profile, slot, { now: context.now, slotCalorieShare: share, ignoreBudget: true }));
      if (candidates.length > 0) {
        budgetRelaxed = true;
        reasons.push(`${slot}: nothing fitted the budget, so the budget rule was relaxed`);
      }
    }
    if (candidates.length === 0) {
      warnings.push(`We could not find a ${slot} recipe that fits your diet, allergies and dislikes.`);
      continue;
    }
    candidatesBySlot[slot] = candidates;

    const recipe = pickRecipeForSlot(context, slot, candidates, proteinSourcesToday, rng, reasons);
    const slotKcal = split[slot].calories;
    picks.push({ item: toItem(recipe, slot, fitPortion(recipe, slotKcal)), recipe, slotKcal, locked: false });
    proteinSourcesToday.push(mainProteinSource(recipe, context.foods));
  }

  if (budgetRelaxed) warnings.push(BUDGET_WARNING);
  return { picks, sides: [], candidatesBySlot, budgetRelaxed, warnings, reasons };
}

const proteinGoal = (context: DayContext) => effectiveTargets(context).protein * CHECK_PLAN_PROTEIN_MIN_PERCENT;
const kcalCeiling = (context: DayContext) => effectiveTargets(context).calories * (1 + CHECK_PLAN_CALORIE_TOLERANCE_PERCENT);

/** Step A of the protein fix: swap the lowest-protein meal for a higher-protein recipe of the same slot. */
function swapLowestProteinMeal(context: DayContext, attempt: Attempt): void {
  const swappable = attempt.picks.filter((p) => !p.locked);
  if (swappable.length === 0) return;
  const lowest = swappable.reduce((a, b) => (b.item.protein < a.item.protein ? b : a));
  const slot = lowest.item.slot;
  const otherKcal = sum(
    [...attempt.picks.filter((p) => p !== lowest).map((p) => p.item), ...attempt.sides],
    (i) => i.kcal,
  );
  const inDay = new Set(attempt.picks.map((p) => p.recipe.id));

  let best: { recipe: PlannerRecipe; fitted: FittedPortion } | null = null;
  for (const recipe of attempt.candidatesBySlot[slot] ?? []) {
    if (inDay.has(recipe.id)) continue;
    const fitted = fitPortion(recipe, lowest.slotKcal);
    if (fitted.protein <= lowest.item.protein) continue; // must have more protein
    if (otherKcal + fitted.kcal > kcalCeiling(context)) continue; // must not push calories too high
    if (best === null || fitted.protein > best.fitted.protein) best = { recipe, fitted };
  }
  if (best) {
    attempt.reasons.push(`protein: swapped ${lowest.recipe.name} for ${best.recipe.name} in ${slot} (${lowest.item.protein} g to ${best.fitted.protein} g)`);
    lowest.recipe = best.recipe;
    lowest.item = toItem(best.recipe, slot, best.fitted);
  }
}

/** Step B of the protein fix: add simple protein sides that fit the diet, until protein is enough. */
function addProteinSides(context: DayContext, attempt: Attempt): void {
  const sides = (context.sides ?? []).filter(
    (side) =>
      dietFits(side, context.profile) &&
      !side.allergens.some((a) => context.profile.allergens.includes(a)) &&
      !side.foodIds.some((id) => context.profile.avoidFoodIds.includes(id)),
  );
  while (attempt.sides.length < MAX_SIDES) {
    const items = [...attempt.picks.map((p) => p.item), ...attempt.sides];
    const totals = totalsOf(items);
    if (totals.protein >= proteinGoal(context)) return;
    const options = sides
      .filter((s) => !attempt.sides.some((added) => added.recipeId === s.id))
      .filter((s) => totals.kcal + s.nutrition.kcal <= kcalCeiling(context))
      .sort((a, b) => b.nutrition.protein - a.nutrition.protein || a.id.localeCompare(b.id));
    const side = options[0];
    if (!side) return;
    attempt.sides.push({
      slot: 'snack',
      kind: 'side',
      recipeId: side.id,
      name: side.name,
      portion: 1,
      homeMeasure: side.homeMeasure,
      kcal: Math.round(side.nutrition.kcal),
      protein: round1(side.nutrition.protein),
      carbs: round1(side.nutrition.carbs),
      fat: round1(side.nutrition.fat),
      costInr: side.costPerServing,
    });
    attempt.reasons.push(`protein: added ${side.name} (+${round1(side.nutrition.protein)} g)`);
  }
}

/**
 * Builds one day: a recipe for each slot of `mealSplit`, portions fitted to the slot calories,
 * protein topped up if it is more than 5% short, then checked with `checkPlan`.
 *
 * - If a slot has no recipe within the budget, ONLY the budget rule is relaxed, with a warning.
 * - If a slot still has no recipe, the day comes back without it and with a warning. It never throws.
 * - If checkPlan fails, the day is built again (up to 5 more times). The best try is returned.
 */
export function buildDay(context: DayContext, rng: Rng): BuiltDay {
  const recipesById = new Map(context.recipes.map((r) => [r.id, r]));
  for (const fixed of Object.values(context.forced ?? {})) recipesById.set(fixed.id, fixed);
  const split = mealSplit(context.targets);
  const treatSlots = SLOTS.filter((slot) => (context.treatSlots ?? []).includes(slot));
  const expectedMeals = SLOTS.length - treatSlots.length;
  let best: { attempt: Attempt; failedRules: string[]; items: PlannedMealItem[] } | null = null;
  let attempts = 0;

  for (let i = 0; i <= MAX_RETRIES; i++) {
    attempts += 1;
    const attempt = buildAttempt(context, rng);

    const protein = () => sum([...attempt.picks.map((p) => p.item), ...attempt.sides], (m) => m.protein);
    if (attempt.picks.length > 0 && protein() < proteinGoal(context)) {
      swapLowestProteinMeal(context, attempt);
      if (protein() < proteinGoal(context)) addProteinSides(context, attempt);
    }

    const items = [...attempt.picks.map((p) => p.item), ...attempt.sides];
    const failedRules = runCheck(context, items, recipesById, context.sides ?? [], attempt.budgetRelaxed);
    if (best === null || failedRules.length < best.failedRules.length) best = { attempt, failedRules, items };
    if (failedRules.length === 0) break;
    // A slot with no recipe at all cannot be fixed by trying again.
    if (attempt.picks.length < expectedMeals && attempt.warnings.some((w) => w.startsWith('We could not find'))) break;
  }

  const { attempt, failedRules, items } = best!;
  const totals = totalsOf(items);
  const warnings = [...attempt.warnings];
  if (failedRules.length > 0 && items.length > 0) {
    warnings.push(`This day does not fully meet the plan rules (${failedRules.join(', ')}).`);
  }
  // Fix the display order: slots in order, the side after the meal of its slot.
  const ordered = SLOTS.flatMap((slot) => items.filter((i) => i.slot === slot).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'recipe' ? -1 : 1)));
  return {
    meals: ordered,
    totals,
    proteinMet: totals.protein >= proteinGoal(context),
    checkPassed: failedRules.length === 0,
    failedRules,
    warnings,
    treats: treatSlots.map((slot) => ({ slot, kcal: split[slot].calories })),
    reasons: attempt.reasons,
    attempts,
  };
}

export { formatQuantity };
