import type { Allergen, DietType, MealType, Region, RecipeStatus, RecipeStyle, UserDietType } from '../schemas/enums.js';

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
  dietType: DietType;
  jainSafe: boolean;
  allergens: Allergen[];
  /** Rupees for one serving (one person's portion, portion 1). */
  costPerServing: number;
  /** Per serving. */
  nutrition: { kcal: number; protein: number; carbs: number; fat: number; fibre: number };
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
  householdSize: number;
  foodStyle?: RecipeStyle;
  region?: Region;
}

/** The few Food fields the planner needs. The API builds this from the Food table. */
export interface PlannerFood {
  name: string;
  proteinPer100g: number;
}
/** Food id -> food. */
export type FoodLookup = Record<string, PlannerFood>;

export type ProteinSource = 'paneer' | 'dal' | 'egg' | 'soya' | 'chana' | 'curd' | 'other';
