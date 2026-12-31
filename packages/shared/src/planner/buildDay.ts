import type { AddOnCard, MainGoalCard } from '../goals/schema.js';
import { checkPlan } from '../nutrition/checkPlan.js';
import {
  CHECK_PLAN_CALORIE_TOLERANCE_PERCENT,
  CHECK_PLAN_FAT_PERCENT_RANGE,
  CHECK_PLAN_PROTEIN_MIN_PERCENT,
  PROTEIN_G_PER_KG_FLOOR,
} from '../nutrition/constants.js';
import { mealSplit } from '../nutrition/mealSplit.js';
import type { MacroTargets, PlannedDay, WeekPlan } from '../nutrition/schema.js';
import type { DietType, MealSideId, MealType } from '../schemas/enums.js';
import { BUDGET_SLACK, filterRecipes, isDislikeActive, sideFits, slotCalorieShare } from './filter.js';
import { isCurdFood, isPulseFood } from '../nutrition/curdAndPulse.js';
import { mealName, recipeOfMeal } from './pairMeal.js';
import { closestPortion, formatQuantity, portionAt, portionOptions, type FittedPortion } from './portion.js';
import { mainProteinSource } from './proteinSource.js';
import { pickWeighted } from './rng.js';
import { SCORE_WEIGHTS, averageCostPerKcal, averageCostPerServing, scoreRecipe, type MealEaten, type PantryStock, type ScoreContext } from './score.js';
import { createDaySearch, proteinCeiling, type DayLimits, type SearchItem } from './searchDay.js';
import { SOYA_LIMITS, hasSoya, soyaPortionFits } from './soya.js';
import type { FoodLookup, MealSide, PlannerProfile, PlannerRecipe, ProteinSide, ProteinSource, Rng } from './types.js';

export const SLOTS: readonly MealType[] = ['breakfast', 'lunch', 'snack', 'dinner'];
/** The planner picks from the best 5 scored recipes of a slot. */
export const TOP_CHOICES = 5;
/** After the first try, a day that fails checkPlan is built again up to this many times. */
export const MAX_RETRIES = 5;
/** Most protein sides added to one day. */
export const MAX_SIDES = 2;

export const BUDGET_WARNING = 'Some meals are a bit over your budget';
export const PROTEIN_SHORT_WARNING = 'Protein is a bit short';

const RULES_WARNING = 'This day does not fully meet the plan rules';
const rulesWarning = (failedRules: string[]) => `${RULES_WARNING} (${failedRules.join(', ')}).`;
/** True for the day warnings that follow from the numbers. They are made again when a dish changes. */
export const isDayNumberWarning = (text: string): boolean => text === BUDGET_WARNING || text === PROTEIN_SHORT_WARNING || text.startsWith(RULES_WARNING);

/** A day may be "a bit short" on protein only down to this share of the target (and never below 0.83 g per kg). */
export const PROTEIN_SHORT_MIN_PERCENT = 0.9;
/** A day below 0.83 g per kg is worse than several other days that miss a target. */
const BELOW_LOWEST_PROTEIN_MISSES = 10;
/** When no day reaches the protein target, the search takes days within this share of the best protein that is possible. */
const SEARCH_NEAR_MOST_PROTEIN = 0.99;
/** Search: random points per recipe, so that weeks differ. The dish scores are mostly 5 to 25. */
const SEARCH_RANDOM_POINTS = 8;
/** Search: points lost when a meal is far from its share of the calories (x the size of the gap, on a log scale). */
const SEARCH_PORTION_POINTS = 36;
/** Search: points for each protein side, so sides are only added when they help. */
const SEARCH_SIDE_POINTS = -4;
/** Search: points for a recipe that other days of the week need more (`saveRecipeIds`). */
const SEARCH_SAVE_POINTS = -15;
/** Search: points for each gram of protein more than the day needs. */
const SEARCH_EXTRA_PROTEIN_POINTS = -0.5;

export interface DayContext {
  recipes: PlannerRecipe[];
  profile: PlannerProfile;
  /** Daily targets. The slots get their share through `mealSplit`. */
  targets: MacroTargets;
  /** Lowest calories a day may have (checkPlan rule). */
  calorieFloor: number;
  /** Body weight, for the 0.83 g per kg protein limit. Without it no day may be "a bit short" on protein. */
  weightKg?: number;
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
  /** Bhakri, roti, rice, dal and curd that go with a dish. Needed to read the saved meals of a plan. */
  mealSides?: MealSide[];
  /** Recipes this day must not use (the week builder passes the ones used yesterday). */
  excludeRecipeIds?: string[];
  /** Recipes fixed for a slot (pins and "new to you" picks). The day builder keeps them and never swaps them. */
  forced?: Partial<Record<MealType, PlannerRecipe>>;
  /** Portions of the fixed recipes that must stay as they are (the other meals of the day in a swap). */
  fixedPortions?: Partial<Record<MealType, number>>;
  /** Slots left as a treat meal: no recipe. Their calories and protein are taken out of the day's targets. */
  treatSlots?: MealType[];
  /** Main protein sources of the meals on earlier days of the week, to rotate sources. */
  proteinSourcesThisWeek?: ProteinSource[];
  /** Stop early when no day meets every target: the caller will try again with more recipes. */
  onlyIfPassing?: boolean;
  /** Recipes to keep for other days of the week when this day can do without them. */
  saveRecipeIds?: string[];
  /** "Make a cheaper plan": low-cost dishes score higher. Every other rule stays the same. */
  preferLowCost?: boolean;
  /** Recipes that get extra points (`SCORE_WEIGHTS.preferred`). `fitWeekToBudget` uses it. */
  preferRecipeIds?: string[];
}

export interface PlannedMealItem {
  slot: MealType;
  kind: 'recipe' | 'side';
  recipeId: string;
  /** What is eaten with the dish. Missing: the dish alone. */
  sides?: MealSideId[];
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
  /** Only protein is short, and by no more than the "a bit short" limits allow (see `isProteinABitShort`). */
  proteinABitShort: boolean;
  /** How far the day is from the targets, to compare days: 0 = meets them all, 1 = protein is a bit short, more = worse. */
  misses: number;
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
    ...(recipe.sides ? { sides: recipe.sides } : {}),
    name: mealName(recipe, fitted.portion),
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

/** What one person's day may cost: a day's share of the weekly budget, plus 20% slack. No limit when the grocery list is the limit. */
function dayBudget(context: DayContext): number {
  if (context.profile.budgetByList) return Infinity;
  return (context.profile.weeklyBudgetInr / (7 * Math.max(1, context.profile.householdSize))) * BUDGET_SLACK;
}

function runCheck(context: DayContext, items: PlannedMealItem[], recipeOf: (item: PlannedMealItem) => PlannerRecipe | undefined, sides: ProteinSide[], budgetRelaxed: boolean): string[] {
  if (items.length === 0) return ['no_meals'];
  const totals = totalsOf(items);
  const day: PlannedDay = {
    calories: totals.kcal,
    protein: totals.protein,
    fat: totals.fat,
    meals: items.map((item) => {
      const recipe = recipeOf(item);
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
  const eff = effectiveTargets(context);
  const result = checkPlan(
    // checkPlan checks every day it is given. One day is enough here: the week builder (step 4) handles repeats across days.
    { days: [day] } as unknown as WeekPlan,
    { calories: eff.calories, floor: eff.floor, protein: eff.protein },
    {
      dietType: checkDietType(context.profile),
      allergens: context.profile.allergens,
      dislikedRecipeIds: context.profile.dislikes.filter((d) => isDislikeActive(d, context.now)).map((d) => d.recipeId),
      // checkPlan sums the day's prices and compares them with this number.
      weeklyBudget: dayBudget(context),
    },
  );
  // When nothing fitted the budget we already warned the user, so a budget failure is expected then.
  return budgetRelaxed ? result.failedRules.filter((rule) => rule !== 'budget') : result.failedRules;
}

/**
 * A vegetarian who wants to lose weight may get a day that is a bit short on protein, because few vegetarian dishes
 * have that much protein for so few calories. Nobody else may, and only protein may be short.
 */
function isProteinABitShort(context: DayContext, failedRules: string[], protein: number): boolean {
  const vegetarian = context.profile.dietType === 'veg' || context.profile.dietType === 'vegan' || context.profile.dietType === 'jain';
  if (!vegetarian || context.mainGoal !== 'lose' || context.weightKg === undefined) return false;
  if (failedRules.length !== 1 || failedRules[0] !== 'protein') return false;
  return protein >= Math.max(effectiveTargets(context).protein * PROTEIN_SHORT_MIN_PERCENT, lowestProtein(context));
}

/** 0.83 g per kg of body weight, less the protein set aside for treat meals. 0 when the weight is not known. */
function lowestProtein(context: DayContext): number {
  const treatProtein = context.targets.protein - effectiveTargets(context).protein;
  return Math.max(0, (context.weightKg ?? 0) * PROTEIN_G_PER_KG_FLOOR - treatProtein);
}

function missesOf(context: DayContext, failedRules: string[], proteinABitShort: boolean, protein: number): number {
  if (failedRules.length === 0) return 0;
  if (proteinABitShort) return 1;
  const missingShare = Math.max(0, 1 - protein / Math.max(1, proteinGoal(context)));
  return 1 + failedRules.length + missingShare + (protein < lowestProtein(context) ? BELOW_LOWEST_PROTEIN_MISSES : 0);
}

const isMain = (slot: MealType) => slot !== 'snack';
const fixedSoyaMains = (context: DayContext) => SLOTS.filter((slot) => isMain(slot) && context.forced?.[slot] && hasSoya(context.forced[slot])).length;
/** An older plan may already have more soya than the limit. A swap then keeps the other meals, but never adds soya. */
const maxSoyaMains = (context: DayContext) => Math.max(SOYA_LIMITS.maxMainMealsPerDay, fixedSoyaMains(context));

/** False when this dish would put more soya on the day than the limits allow. `soyaMains`: main meals that have soya already. */
function soyaFits(context: DayContext, slot: MealType, recipe: PlannerRecipe, soyaMains: number): boolean {
  if (!hasSoya(recipe)) return true;
  if (isMain(slot)) return soyaMains < SOYA_LIMITS.maxMainMealsPerDay;
  return SOYA_LIMITS.maxSnacksPerDay > 0 && portionsFor(context, slot, recipe).length > 0;
}

/** The normal home portions of a dish in this slot. A soya snack has only the small ones. */
export function portionsFor(context: DayContext, slot: MealType, recipe: PlannerRecipe): FittedPortion[] {
  return portionOptions(recipe, context.foods).filter((option) => soyaPortionFits(recipe, slot, option.portion, context.foods));
}

/** The portion closest to the calories of the slot. A pinned soya snack that is always too big keeps its smallest portion. */
function fitTo(context: DayContext, slot: MealType, recipe: PlannerRecipe, kcal: number): FittedPortion {
  const options = portionsFor(context, slot, recipe);
  return closestPortion(recipe, kcal, options.length > 0 ? options : portionOptions(recipe, context.foods).slice(0, 1));
}

/** Jain: sides are eaten with the snack, so curd is not added to a snack with dal, besan or soya. */
function sideClashes(context: DayContext, side: ProteinSide, snack: PlannerRecipe): boolean {
  const foodsOf = (ids: string[]) => ids.flatMap((id) => context.foods[id] ?? []);
  return context.profile.dietType === 'jain' && isCurdFood(side) && foodsOf(snack.ingredients.map((i) => i.foodId)).some(isPulseFood);
}

/** The recipes for a slot. When nothing fits the budget, ONLY the budget rule is relaxed. */
function slotCandidates(context: DayContext, slot: MealType, taken: string[], soyaMains: number): { candidates: PlannerRecipe[]; budgetRelaxed: boolean } {
  const out = new Set([...(context.excludeRecipeIds ?? []), ...taken]);
  const options = { now: context.now, slotCalorieShare: slotCalorieShare(mealSplit(context.targets), slot) };
  const usable = (ignoreBudget: boolean) => filterRecipes(context.recipes, context.profile, slot, { ...options, ignoreBudget }).filter((r) => !out.has(r.id) && soyaFits(context, slot, r, soyaMains));
  const candidates = usable(false);
  if (candidates.length > 0) return { candidates, budgetRelaxed: false };
  const relaxed = usable(true);
  return { candidates: relaxed, budgetRelaxed: relaxed.length > 0 };
}

export function scoreContextFor(context: DayContext, slot: MealType, candidates: PlannerRecipe[], proteinSourcesToday: ProteinSource[]): ScoreContext {
  return {
    slot,
    mainGoal: context.mainGoal,
    addOns: context.addOns,
    foodStyle: context.profile.foodStyle,
    region: context.profile.region,
    likedRecipeIds: context.likedRecipeIds ?? [],
    skippedRecipeIds: context.skippedRecipeIds ?? [],
    pantry: context.pantry,
    slotAverageCost: averageCostPerServing(candidates),
    lowCostAverage: context.preferLowCost ? averageCostPerKcal(candidates) : undefined,
    preferRecipeIds: context.preferRecipeIds,
    recentMeals: context.recentMeals ?? [],
    proteinSourcesToday,
    proteinSourcesThisWeek: context.proteinSourcesThisWeek,
    foods: context.foods,
  };
}

function pickRecipeForSlot(
  context: DayContext,
  slot: MealType,
  candidates: PlannerRecipe[],
  proteinSourcesToday: ProteinSource[],
  rng: Rng,
  reasons: string[],
): PlannerRecipe {
  const scoreContext = scoreContextFor(context, slot, candidates, proteinSourcesToday);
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

/** The portions a fixed recipe may have: the one it already has, or any normal one. */
function fixedOptions(context: DayContext, slot: MealType, recipe: PlannerRecipe): FittedPortion[] {
  const portion = context.fixedPortions?.[slot];
  return portion === undefined ? portionsFor(context, slot, recipe) : [portionAt(recipe, portion, context.foods)];
}

const soyaMainsOf = (picks: Pick[]) => picks.filter((p) => isMain(p.item.slot) && hasSoya(p.recipe)).length;

function buildAttempt(context: DayContext, rng: Rng): Attempt {
  const split = mealSplit(context.targets);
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
    const slotKcal = split[slot].calories;
    const kept = context.fixedPortions?.[slot];
    const fitted = kept === undefined ? fitTo(context, slot, fixed, slotKcal) : portionAt(fixed, kept, context.foods);
    picks.push({ item: toItem(fixed, slot, fitted), recipe: fixed, slotKcal, locked: true });
    proteinSourcesToday.push(mainProteinSource(fixed, context.foods));
    reasons.push(`${slot}: ${fixed.name} (fixed for this slot)`);
  }

  for (const slot of SLOTS) {
    if (treat.has(slot) || context.forced?.[slot]) continue;
    const { candidates, budgetRelaxed: relaxed } = slotCandidates(context, slot, picks.map((p) => p.recipe.id), soyaMainsOf(picks));
    if (relaxed) {
      budgetRelaxed = true;
      reasons.push(`${slot}: nothing fitted the budget, so the budget rule was relaxed`);
    }
    if (candidates.length === 0) {
      warnings.push(`We could not find a ${slot} recipe that fits your diet, allergies and dislikes.`);
      continue;
    }
    candidatesBySlot[slot] = candidates;

    const recipe = pickRecipeForSlot(context, slot, candidates, proteinSourcesToday, rng, reasons);
    const slotKcal = split[slot].calories;
    picks.push({ item: toItem(recipe, slot, fitTo(context, slot, recipe, slotKcal)), recipe, slotKcal, locked: false });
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
  const soyaMains = soyaMainsOf(attempt.picks.filter((p) => p !== lowest));

  let best: { recipe: PlannerRecipe; fitted: FittedPortion } | null = null;
  for (const recipe of attempt.candidatesBySlot[slot] ?? []) {
    if (inDay.has(recipe.id) || !soyaFits(context, slot, recipe, soyaMains)) continue;
    const fitted = fitTo(context, slot, recipe, lowest.slotKcal);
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

/** One serving of a side, with the rounded numbers the plan shows. */
function sidePortion(side: ProteinSide): FittedPortion {
  return {
    portion: 1,
    homeMeasure: side.homeMeasure,
    kcal: Math.round(side.nutrition.kcal),
    protein: round1(side.nutrition.protein),
    carbs: round1(side.nutrition.carbs),
    fat: round1(side.nutrition.fat),
    costInr: side.costPerServing,
  };
}

const toSideItem = (side: ProteinSide): PlannedMealItem => ({ slot: 'snack', kind: 'side', recipeId: side.id, name: side.name, ...sidePortion(side) });

/** Step B of the protein fix: add simple protein sides that fit the diet, until protein is enough. */
function addProteinSides(context: DayContext, attempt: Attempt): void {
  const snack = attempt.picks.find((p) => p.item.slot === 'snack')?.recipe;
  const sides = (context.sides ?? []).filter((side) => sideFits(side, context.profile) && !(snack && sideClashes(context, side, snack)));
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
    attempt.sides.push(toSideItem(side));
    attempt.reasons.push(`protein: added ${side.name} (+${round1(side.nutrition.protein)} g)`);
  }
}

/**
 * The slot lists for each way to spread soya over the main meals, for example only at lunch. A main meal that is not
 * chosen loses its soya dishes. This keeps the protein ceiling low enough to be useful.
 */
function soyaCases(slots: Partial<Record<MealType, SearchItem[]>>, max: number): SearchItem[][][] {
  const used = SLOTS.filter((slot) => slots[slot]);
  const mains = used.filter(isMain);
  const subsets = mains.reduce<MealType[][]>((sets, slot) => [...sets, ...sets.map((set) => [...set, slot])], [[]]);
  const size = Math.min(max, mains.length);
  return subsets
    .filter((set) => set.length === size)
    .map((set) => used.map((slot) => slots[slot]!.filter((item) => !item.soya || !isMain(slot) || set.includes(slot))))
    .filter((lists) => lists.every((list) => list.length > 0));
}

/**
 * Looks at every allowed recipe in every normal portion, with and without protein sides, and returns the best-scored day
 * that meets calories, fat, budget and protein. If no day has enough protein, the day it returns has within 1% of the
 * most protein that the allowed recipes can give.
 * null: a slot has no recipe, or no day meets calories, fat and budget.
 */
function searchBestDay(context: DayContext, rng: Rng): Attempt | null {
  const split = mealSplit(context.targets);
  const treat = new Set(context.treatSlots ?? []);
  const fixedIds = Object.values(context.forced ?? {}).map((r) => r.id);
  const slots: Partial<Record<MealType, SearchItem[]>> = {};
  const soyaBefore = fixedSoyaMains(context);
  let budgetRelaxed = false;
  for (const slot of SLOTS) {
    if (treat.has(slot)) continue;
    const fixed = context.forced?.[slot];
    const found = fixed ? { candidates: [fixed], budgetRelaxed: false } : slotCandidates(context, slot, fixedIds, isMain(slot) ? soyaBefore : 0);
    if (found.candidates.length === 0) return null;
    budgetRelaxed ||= found.budgetRelaxed;
    // The same protein source twice today depends on the other meals, so the search counts it, not the score.
    const scoreContext = scoreContextFor(context, slot, found.candidates, []);
    slots[slot] = found.candidates.flatMap((recipe) => {
      const saved = context.saveRecipeIds?.includes(recipe.id) ? SEARCH_SAVE_POINTS : 0;
      const points = scoreRecipe(recipe, scoreContext).score + saved + rng() * SEARCH_RANDOM_POINTS;
      const source = mainProteinSource(recipe, context.foods);
      return (fixed ? fixedOptions(context, slot, recipe) : portionsFor(context, slot, recipe)).map((fitted) => ({
        recipe,
        fitted,
        source,
        soya: hasSoya(recipe),
        points: points - SEARCH_PORTION_POINTS * Math.abs(Math.log(Math.max(1, fitted.kcal) / Math.max(1, split[slot].calories))),
      }));
    });
  }

  const eff = effectiveTargets(context);
  const tolerance = eff.calories * CHECK_PLAN_CALORIE_TOLERANCE_PERCENT;
  const limits: Omit<DayLimits, 'minProtein'> = {
    minKcal: Math.max(eff.floor, eff.calories - tolerance),
    maxKcal: eff.calories + tolerance,
    minFatShare: CHECK_PLAN_FAT_PERCENT_RANGE.min,
    maxFatShare: CHECK_PLAN_FAT_PERCENT_RANGE.max,
    maxCostInr: budgetRelaxed ? Infinity : dayBudget(context),
  };
  const sides = (context.sides ?? []).filter((side) => sideFits(side, context.profile));
  const mayPass = Math.max(...soyaCases(slots, maxSoyaMains(context)).map((lists) => proteinCeiling(lists, sides.map(sidePortion), MAX_SIDES, limits))) >= proteinGoal(context) - 0.01;
  if (!mayPass && context.onlyIfPassing) return null;
  const search = createDaySearch(slots, sides, sidePortion, {
    sameSourcePoints: SCORE_WEIGHTS.sameProteinSourceToday,
    sidePoints: SEARCH_SIDE_POINTS,
    maxSides: MAX_SIDES,
    extraProteinPoints: SEARCH_EXTRA_PROTEIN_POINTS,
    maxSoyaMains: maxSoyaMains(context),
    sideClashes: (side, snack) => sideClashes(context, side, snack.recipe),
  });
  let found = mayPass ? search.find({ ...limits, minProtein: proteinGoal(context) }) : null;
  if (!found && !context.onlyIfPassing) {
    const most = search.mostProtein(limits);
    found = most === null ? null : search.find({ ...limits, minProtein: most * SEARCH_NEAR_MOST_PROTEIN });
  }
  if (!found) return null;
  const picks = SLOTS.flatMap((slot) =>
    found.items
      .filter((item) => slots[slot]?.includes(item))
      .map((item) => ({ item: toItem(item.recipe, slot, item.fitted), recipe: item.recipe, slotKcal: split[slot].calories, locked: context.forced?.[slot] !== undefined })),
  );
  return {
    picks,
    sides: found.sides.map(toSideItem),
    candidatesBySlot: {},
    budgetRelaxed,
    warnings: budgetRelaxed ? [BUDGET_WARNING] : [],
    reasons: [
      ...picks.map((p) => `${p.item.slot}: ${p.recipe.name}, ${p.item.homeMeasure} (chosen together with the other meals to meet the targets)`),
      ...found.sides.map((side) => `protein: added ${side.name}`),
    ],
  };
}

/**
 * Builds one day: a recipe for each slot of `mealSplit`, portions fitted to the slot calories,
 * protein topped up if it is more than 5% short, then checked with `checkPlan`.
 *
 * - If a slot has no recipe within the budget, ONLY the budget rule is relaxed, with a warning.
 * - If a slot still has no recipe, the day comes back without it and with a warning. It never throws.
 * - If checkPlan fails, the day is built again (up to 5 more times).
 * - If that does not help, all allowed recipes and portions are searched (see `searchBestDay`). The best day is returned.
 */
export function buildDay(context: DayContext, rng: Rng): BuiltDay {
  const recipesById = new Map(context.recipes.map((r) => [r.id, r]));
  for (const fixed of Object.values(context.forced ?? {})) recipesById.set(fixed.id, fixed);
  const recipeOf = (item: PlannedMealItem) => recipesById.get(item.recipeId);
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
    const failedRules = runCheck(context, items, recipeOf, context.sides ?? [], attempt.budgetRelaxed);
    if (best === null || failedRules.length < best.failedRules.length) best = { attempt, failedRules, items };
    if (failedRules.length === 0) break;
    // A slot with no recipe at all cannot be fixed by trying again.
    if (attempt.picks.length < expectedMeals && attempt.warnings.some((w) => w.startsWith('We could not find'))) break;
  }

  if (best!.failedRules.length > 0 && best!.items.length > 0) {
    const attempt = searchBestDay(context, rng);
    if (attempt) {
      const items = [...attempt.picks.map((p) => p.item), ...attempt.sides];
      const failedRules = runCheck(context, items, recipeOf, context.sides ?? [], attempt.budgetRelaxed);
      if (failedRules.length <= best!.failedRules.length) best = { attempt, failedRules, items };
    }
  }

  const { attempt, failedRules, items } = best!;
  const totals = totalsOf(items);
  const warnings = [...attempt.warnings];
  const proteinABitShort = isProteinABitShort(context, failedRules, totals.protein);
  if (proteinABitShort) {
    warnings.push(PROTEIN_SHORT_WARNING);
  } else if (failedRules.length > 0 && items.length > 0) {
    warnings.push(rulesWarning(failedRules));
  }
  // Fix the display order: slots in order, the side after the meal of its slot.
  const ordered = SLOTS.flatMap((slot) => items.filter((i) => i.slot === slot).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'recipe' ? -1 : 1)));
  return {
    meals: ordered,
    totals,
    proteinMet: totals.protein >= proteinGoal(context),
    checkPassed: failedRules.length === 0,
    proteinABitShort,
    misses: missesOf(context, failedRules, proteinABitShort, totals.protein),
    failedRules,
    warnings,
    treats: treatSlots.map((slot) => ({ slot, kcal: split[slot].calories })),
    reasons: attempt.reasons,
    attempts,
  };
}

/** Checks a day whose meals are already chosen, with the same rules as `buildDay`. Nothing is swapped or added. */
export function reviewItems(context: DayContext, items: PlannedMealItem[], budgetRelaxed: boolean) {
  const failedRules = runCheck(context, items, (item) => recipeOfMeal(item, context), context.sides ?? [], budgetRelaxed);
  const totals = totalsOf(items);
  const proteinABitShort = isProteinABitShort(context, failedRules, totals.protein);
  const warnings: string[] = budgetRelaxed ? [BUDGET_WARNING] : [];
  if (proteinABitShort) warnings.push(PROTEIN_SHORT_WARNING);
  else if (failedRules.length > 0 && items.length > 0) warnings.push(rulesWarning(failedRules));
  return {
    totals,
    proteinMet: totals.protein >= proteinGoal(context),
    checkPassed: failedRules.length === 0,
    failedRules,
    misses: missesOf(context, failedRules, proteinABitShort, totals.protein),
    warnings,
  };
}

export { formatQuantity };
