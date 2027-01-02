import type { LeaveOutId } from '../nutrition/leaveOut.js';
import type { Allergen, DietType, FoodCategory, MainSideId, MealSideId, MealType, Region, RecipeStatus, RecipeStyle, UserDietType } from '../schemas/enums.js';

/**
 * A recipe as the planner sees it: plain data, no database types.
 * The API builds this from the Recipe model (its `computed` block holds nutrition, diet type, allergens and cost).
 */
export interface PlannerRecipe {
  id: string;
  name: string;
  /** Raw grams per serving. `foodId` points to the Food table. */
  ingredients: { foodId: string; rawGrams: number }[];
  mealTypes: MealType[];
  regions: Region[];
  styles: RecipeStyle[];
  tags: string[];
  status: RecipeStatus;
  /** The user's own dish. Only the user puts it in a meal: the planner never picks, swaps in or pins it. */
  isOwn?: boolean;
  /** Never planned, suggested or found any more. Plans that already have it keep it. */
  hidden?: boolean;
  dietType: DietType;
  jainSafe: boolean;
  allergens: Allergen[];
  /** Made without these for this user, because of an allergy. `allergens` no longer has them. */
  leaveOut?: LeaveOutId[];
  /** Rupees for one serving (one person's portion, portion 1). */
  costPerServing: number;
  /** How one serving is measured at home, for example 2 rotis or 1 katori. The API fills it from the PortionMeasure. */
  serving?: { unit: string; quantity: number };
  /** Per serving. */
  nutrition: { kcal: number; protein: number; carbs: number; fat: number; fibre: number };
  /** The dish is eaten with this side (see `pairMeal`). Missing: it is a full meal, a snack or a breakfast by itself. */
  mainSide?: MainSideId;
  /** Recipes with the same word here are versions of the same dish (see `isOtherVersion`). */
  sameDish?: string;
  /** A home recipe from a named source. */
  fromSource?: boolean;
  /** Food id: the planner uses this dish only for a user who picked this food ("Foods I want"). */
  onlyIfPicked?: string;
  /** The planner never picks or swaps in this dish, but the user may: fruit juice, or an `onlyIfPicked` dish of a food the user did not pick. */
  byHandOnly?: boolean;
  /** Set when this is a dish WITH its sides: which ones, what they are made of, and the dish alone. */
  sides?: MealSideId[];
  sideParts?: MealSide[];
  plain?: PlannerRecipe;
}

/** One serving of bhakri, poli, roti, rice, dal or curd next to a dish. The API builds it from `MEAL_SIDES` and the Food table. */
export interface MealSide {
  id: MealSideId;
  name: string;
  /** Never cut: 2 bhakri in one serving. */
  pieces?: number;
  /** The amount is our own, not from a source. */
  ownAmount?: boolean;
  ingredients: { foodId: string; rawGrams: number }[];
  dietType: DietType;
  jainSafe: boolean;
  allergens: Allergen[];
  nutrition: PlannerRecipe['nutrition'];
  costPerServing: number;
}

/** A dislike the user gave to a recipe, with the date it was given (RecipeFeedback.createdAt). */
export interface RecipeDislike {
  recipeId: string;
  dislikedAt: Date | string;
}

/** The parts of the user's profile that the planner reads. */
export interface PlannerProfile {
  dietType: UserDietType;
  allergens: Allergen[];
  /** "I avoid": Food ids. A recipe with any of these ingredients is out. */
  avoidFoodIds: string[];
  /** Recipes the user chose "Never show this again" for. */
  neverRecipeIds: string[];
  /** Recipes the user disliked, with dates. */
  dislikes: RecipeDislike[];
  weeklyBudgetInr: number;
  /**
   * The budget is compared with the grocery list (full packs, minus food at home, see `fitWeekToBudget`), so the rules that
   * compare it with the grams used are off.
   */
  budgetByList?: boolean;
  householdSize: number;
  foodStyle?: RecipeStyle;
  region?: Region;
}

/** The few Food fields the planner needs. The API builds this from the Food table. */
export interface PlannerFood {
  name: string;
  /** What the user sees, when it is not `name`. */
  displayName?: string;
  category?: FoodCategory;
  /** The part that is eaten, without peel and seeds. Missing: all of it. */
  ediblePart?: number;
  proteinPer100g: number;
}
/** Food id -> food. */
export type FoodLookup = Record<string, PlannerFood>;

export type ProteinSource = 'paneer' | 'dal' | 'egg' | 'soya' | 'chana' | 'curd' | 'other';

/** A random number generator: returns a number from 0 up to (not including) 1. Pass a seeded one for repeatable results. */
export type Rng = () => number;

/** A simple protein side the planner may add to a day when protein is short (curd, eggs, roasted chana, milk). */
export interface ProteinSide {
  id: string;
  name: string;
  dietType: DietType;
  jainSafe: boolean;
  allergens: Allergen[];
  /** Food ids it is made of, so "I avoid" can be checked. */
  foodIds: string[];
  /** Raw grams of ONE serving, for the grocery list. A side is one food, and `id` is its Food id. */
  rawGrams: number;
  /** Numbers for ONE serving, computed by code from the Food table. */
  nutrition: { kcal: number; protein: number; carbs: number; fat: number };
  costPerServing: number;
  /** Home measure for one serving, for example "1 katori curd". */
  homeMeasure: string;
}
