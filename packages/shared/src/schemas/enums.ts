import { z } from 'zod';

/** Diet classification for foods and recipes — does NOT include 'jain' (use userDietTypeSchema for user prefs). */
export const dietTypeSchema = z.enum(['vegan', 'veg', 'egg', 'nonveg']);
export type DietType = z.infer<typeof dietTypeSchema>;

/** Order of restrictiveness, least to most inclusive of animal-derived ingredients. */
export const DIET_TYPE_RANK: Record<DietType, number> = {
  vegan: 0,
  veg: 1,
  egg: 2,
  nonveg: 3,
};

/** Diet preference for users — includes 'jain' (served Jain-safe veg/vegan recipes). */
export const userDietTypeSchema = z.enum(['vegan', 'jain', 'veg', 'egg', 'nonveg']);
export type UserDietType = z.infer<typeof userDietTypeSchema>;

export const foodCategorySchema = z.enum([
  'grain',
  'pulse',
  'vegetable',
  'fruit',
  'dairy',
  'meat',
  'egg',
  'nuts_seeds',
  'spice_condiment',
  'fat_oil',
  'sweetener',
  'beverage',
  'other',
]);
export type FoodCategory = z.infer<typeof foodCategorySchema>;

export const allergenSchema = z.enum([
  'milk',
  'egg',
  'peanut',
  'tree_nut',
  'soy',
  'gluten',
  'sesame',
  'fish',
  'shellfish',
  'mustard',
]);
export type Allergen = z.infer<typeof allergenSchema>;

export const mealTypeSchema = z.enum(['breakfast', 'lunch', 'snack', 'dinner']);
export type MealType = z.infer<typeof mealTypeSchema>;

export const regionSchema = z.enum([
  'pan_indian',
  'north_indian',
  'south_indian',
  'maharashtrian',
  'gujarati',
  'bengali',
  'punjabi',
  'west_indian',
  'east_indian',
]);
export type Region = z.infer<typeof regionSchema>;

/** What a user can pick. The other regions stay valid for users who saved one before. */
export const regionChoiceSchema = regionSchema.extract(['north_indian', 'south_indian', 'maharashtrian', 'west_indian', 'east_indian']);
export type RegionChoice = z.infer<typeof regionChoiceSchema>;

/** What is eaten with a curry, dal or sabzi. */
export const mainSideSchema = z.enum(['bhakri', 'poli', 'roti', 'rice']);
export type MainSideId = z.infer<typeof mainSideSchema>;
/** The same, with the second sides for a meal that is low in protein. */
export const mealSideSchema = z.enum([...mainSideSchema.options, 'dal', 'curd']);
export type MealSideId = z.infer<typeof mealSideSchema>;

export const recipeStyleSchema = z.enum(['home', 'mixed', 'modern']);
export type RecipeStyle = z.infer<typeof recipeStyleSchema>;

export const recipeStatusSchema = z.enum(['draft', 'approved', 'retired']);
export type RecipeStatus = z.infer<typeof recipeStatusSchema>;
