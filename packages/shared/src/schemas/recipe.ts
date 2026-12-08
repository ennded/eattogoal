import { z } from 'zod';
import { objectIdString } from './ids.js';
import {
  allergenSchema,
  dietTypeSchema,
  mealTypeSchema,
  recipeStatusSchema,
  recipeStyleSchema,
  regionSchema,
} from './enums.js';

export const recipeIngredientSchema = z.object({
  foodId: objectIdString,
  /** Raw grams of this ingredient per single serving of the recipe. */
  rawGrams: z.number().nonnegative(),
});
export type RecipeIngredient = z.infer<typeof recipeIngredientSchema>;

export const servingMeasureSchema = z.object({
  portionMeasureId: objectIdString,
  quantity: z.number().positive(),
});
export type ServingMeasure = z.infer<typeof servingMeasureSchema>;

export const nutritionPerServingSchema = z.object({
  kcal: z.number().nonnegative(),
  protein: z.number().nonnegative(),
  carbs: z.number().nonnegative(),
  fat: z.number().nonnegative(),
  fibre: z.number().nonnegative(),
});
export type NutritionPerServing = z.infer<typeof nutritionPerServingSchema>;

export const recipeComputedSchema = z.object({
  nutrition: nutritionPerServingSchema,
  dietType: dietTypeSchema,
  jainSafe: z.boolean(),
  allergens: z.array(allergenSchema),
  costPerServing: z.number().nonnegative(),
});
export type RecipeComputed = z.infer<typeof recipeComputedSchema>;

export const recipeInputSchema = z.object({
  name: z.string().min(1).max(200),
  ingredients: z.array(recipeIngredientSchema).min(1),
  mealTypes: z.array(mealTypeSchema).min(1),
  regions: z.array(regionSchema).min(1),
  styles: z.array(recipeStyleSchema).min(1),
  tags: z.array(z.string().min(1)).default([]),
  servingMeasure: servingMeasureSchema,
  status: recipeStatusSchema.default('draft'),
});
export type RecipeInput = z.infer<typeof recipeInputSchema>;

export const recipeUpdateSchema = recipeInputSchema.partial();
export type RecipeUpdate = z.infer<typeof recipeUpdateSchema>;

export const recipeSchema = recipeInputSchema.extend({
  id: objectIdString,
  computed: recipeComputedSchema,
});
export type Recipe = z.infer<typeof recipeSchema>;
