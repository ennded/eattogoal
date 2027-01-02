import { z } from 'zod';
import { objectIdString } from './ids.js';
import { recipeSeasoningsSchema } from './seasonings.js';
import {
  allergenSchema,
  dietTypeSchema,
  mainSideSchema,
  mealTypeSchema,
  recipeStatusSchema,
  recipeStyleSchema,
  regionSchema,
} from './enums.js';

export const recipeIngredientSchema = z.object({
  foodId: objectIdString,
  /** Raw grams of this ingredient per single serving of the recipe. 0: optional, it counts for allergies and diet only. */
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

/** How to cook it, one step per line. Written by the team, never by AI. */
export const MAX_RECIPE_STEPS = 20;
export const MAX_RECIPE_STEP_LENGTH = 500;
export const recipeStepsSchema = z.array(z.string().trim().min(1).max(MAX_RECIPE_STEP_LENGTH)).max(MAX_RECIPE_STEPS);

/** Cooking time in whole minutes, from 1 to 600 (10 hours). */
export const cookMinutesSchema = z.number().int().min(1).max(600);

export const recipeSourceSchema = z.object({ name: z.string().min(1).max(100), url: z.url({ protocol: /^https?$/ }) });
export type RecipeSource = z.infer<typeof recipeSourceSchema>;

export const recipeInputSchema = z.object({
  name: z.string().min(1).max(200),
  ingredients: z.array(recipeIngredientSchema).min(1),
  mealTypes: z.array(mealTypeSchema).min(1),
  regions: z.array(regionSchema).min(1),
  styles: z.array(recipeStyleSchema).min(1),
  tags: z.array(z.string().min(1)).default([]),
  servingMeasure: servingMeasureSchema,
  status: recipeStatusSchema.default('draft'),
  steps: recipeStepsSchema.default([]),
  /** null: not known yet. */
  cookMinutes: cookMinutesSchema.nullable().default(null),
  /** Masala and tempering that can hide an allergen. null: not recorded yet (see recipeSeasoningsSchema). */
  seasonings: recipeSeasoningsSchema.default(null),
  /** Not planned or suggested any more. Plans that already have the dish still open it. */
  hidden: z.boolean().optional(),
  /** Eaten with this side at lunch and dinner. Missing: a full meal, a breakfast or a snack. */
  mainSide: mainSideSchema.optional(),
  /** The same word on two recipes: versions of one dish. A week has only one of them. */
  sameDish: z.string().min(1).max(60).optional(),
  /** Where a home recipe comes from. */
  source: recipeSourceSchema.optional(),
  /** Names of what the cook may add. Not in the numbers. */
  optionalItems: z.array(z.string().min(1).max(100)).max(10).optional(),
  /** Made with plain oil, although the source prefers another one. */
  plainOil: z.boolean().optional(),
  /** The name of a food. Planned only for a user who picked this food in "Foods I want". */
  onlyIfPicked: z.string().min(1).max(100).optional(),
});
export type RecipeInput = z.infer<typeof recipeInputSchema>;

/**
 * Fields that are not sent stay as they are, so `tags`, `steps`, `cookMinutes` and `seasonings` have no default here
 * (in zod 4 a default still applies inside `.partial()`, which would wipe the saved value).
 * `status` keeps its default on purpose: an edited recipe goes back to draft, because it needs review again.
 */
export const recipeUpdateSchema = recipeInputSchema
  .extend({
    tags: recipeInputSchema.shape.tags.unwrap(),
    steps: recipeStepsSchema,
    cookMinutes: cookMinutesSchema.nullable(),
    seasonings: recipeSeasoningsSchema,
  })
  .partial();
export type RecipeUpdate = z.infer<typeof recipeUpdateSchema>;

export const recipeSchema = recipeInputSchema.extend({
  id: objectIdString,
  computed: recipeComputedSchema,
});
export type Recipe = z.infer<typeof recipeSchema>;
