import { DIET_TYPE_RANK, type MealType } from '../schemas/enums.js';
import type { MealSplit } from '../nutrition/mealSplit.js';
import type { PlannerProfile, PlannerRecipe, ProteinSide, RecipeDislike } from './types.js';

/** A disliked recipe stays out for this many days. After that it may come back. */
export const DISLIKE_COOLDOWN_DAYS = 42;
/** The per-meal budget may be exceeded by this much (20%). */
export const BUDGET_SLACK = 1.2;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface FilterOptions {
  /** Today. Passed in so the function stays pure and tests are repeatable. */
  now: Date;
  /** This slot's share of the day's calories, from 0 to 1 (see `slotCalorieShare`). */
  slotCalorieShare: number;
  /** Portion multiplier used to check the cost. Default 1. */
  portion?: number;
  /** Skip ONLY the budget rule. Used as a fallback when nothing fits the budget. All other rules stay on. */
  ignoreBudget?: boolean;
  /** Accept the user's own dish, and a dish that only the user may choose. Only to check a plan that already has it. */
  allowOwn?: boolean;
  /** Accept a hidden dish. Only to check a plan that already has it. */
  allowHidden?: boolean;
}

/** This slot's share of the day's calories, taken from `mealSplit`. */
export function slotCalorieShare(split: MealSplit, slot: MealType): number {
  const total = split.breakfast.calories + split.lunch.calories + split.snack.calories + split.dinner.calories;
  return total > 0 ? split[slot].calories / total : 0;
}

/** Rupees one meal in this slot may cost: weekly budget / (7 x people) x the slot's calorie share x 1.2. */
export function perMealBudget(profile: PlannerProfile, slotShare: number): number {
  const people = Math.max(1, profile.householdSize);
  return (profile.weeklyBudgetInr / (7 * people)) * slotShare * BUDGET_SLACK;
}

export type RejectReason =
  | 'not_approved'
  | 'hidden'
  | 'own_dish'
  | 'by_hand'
  | 'wrong_slot'
  | 'diet'
  | 'allergen'
  | 'avoided_ingredient'
  | 'never'
  | 'recent_dislike'
  | 'over_budget';

/** True when a recipe (or side) of this diet type fits the user diet. Jain needs jainSafe and no egg or meat. */
export function dietFits(recipe: Pick<PlannerRecipe, 'dietType' | 'jainSafe'>, profile: Pick<PlannerProfile, 'dietType'>): boolean {
  switch (profile.dietType) {
    case 'jain':
      // Jain-safe recipes only, and never egg or meat.
      return recipe.jainSafe && DIET_TYPE_RANK[recipe.dietType] <= DIET_TYPE_RANK.veg;
    case 'vegan':
      return DIET_TYPE_RANK[recipe.dietType] <= DIET_TYPE_RANK.vegan;
    case 'veg':
      return DIET_TYPE_RANK[recipe.dietType] <= DIET_TYPE_RANK.veg;
    case 'egg':
      return DIET_TYPE_RANK[recipe.dietType] <= DIET_TYPE_RANK.egg;
    case 'nonveg':
      return true;
  }
}

/**
 * True when a protein side passes the same diet, allergy and "I avoid" rules as a recipe:
 * eggs only for egg and non-veg diets, curd and milk never with a milk allergy.
 */
export function sideFits(side: Pick<ProteinSide, 'dietType' | 'jainSafe' | 'allergens' | 'foodIds'>, profile: PlannerProfile): boolean {
  return (
    dietFits(side, profile) &&
    !side.allergens.some((a) => profile.allergens.includes(a)) &&
    !side.foodIds.some((id) => profile.avoidFoodIds.includes(id))
  );
}

/** A dislike still counts for 42 days. A dislike exactly 42 days old is over. */
export function isDislikeActive(dislike: RecipeDislike, now: Date): boolean {
  const ageDays = (now.getTime() - new Date(dislike.dislikedAt).getTime()) / MS_PER_DAY;
  return ageDays < DISLIKE_COOLDOWN_DAYS;
}

function dislikedRecently(recipeId: string, profile: PlannerProfile, now: Date): boolean {
  return profile.dislikes.some((d) => d.recipeId === recipeId && isDislikeActive(d, now));
}

/** The first hard rule this recipe breaks, or null when it passes all of them. Handy for debugging. */
export function rejectReason(
  recipe: PlannerRecipe,
  profile: PlannerProfile,
  slot: MealType,
  options: FilterOptions,
): RejectReason | null {
  if (recipe.status !== 'approved') return 'not_approved';
  if (recipe.hidden && !options.allowHidden) return 'hidden';
  if (recipe.isOwn && !options.allowOwn) return 'own_dish';
  if (recipe.byHandOnly && !options.allowOwn) return 'by_hand';
  if (!recipe.mealTypes.includes(slot)) return 'wrong_slot';
  if (!dietFits(recipe, profile)) return 'diet';
  if (recipe.allergens.some((a) => profile.allergens.includes(a))) return 'allergen';
  if (recipe.ingredients.some((i) => profile.avoidFoodIds.includes(i.foodId))) return 'avoided_ingredient';
  if (profile.neverRecipeIds.includes(recipe.id)) return 'never';
  if (dislikedRecently(recipe.id, profile, options.now)) return 'recent_dislike';
  if (options.ignoreBudget || profile.budgetByList) return null;
  const portion = options.portion ?? 1;
  if (recipe.costPerServing * portion > perMealBudget(profile, options.slotCalorieShare)) return 'over_budget';
  return null;
}

/**
 * Returns the recipes that pass ALL hard rules for this slot, in the same order.
 * Food style and region are NOT filters here: they only add points in scoring (step 2).
 */
export function filterRecipes(
  recipes: PlannerRecipe[],
  profile: PlannerProfile,
  slot: MealType,
  options: FilterOptions,
): PlannerRecipe[] {
  return recipes.filter((r) => rejectReason(r, profile, slot, options) === null);
}
