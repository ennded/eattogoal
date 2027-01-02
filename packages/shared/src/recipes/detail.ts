import { z } from 'zod';
import { leaveOutIdSchema } from '../nutrition/leaveOut.js';
import { allergenSchema, userDietTypeSchema } from '../schemas/enums.js';
import { objectIdString } from '../schemas/ids.js';
import { cookMinutesSchema, nutritionPerServingSchema, recipeSourceSchema, recipeStepsSchema } from '../schemas/recipe.js';

export const recipeDetailIngredientSchema = z.object({
  foodId: objectIdString,
  name: z.string().min(1),
  /** Raw grams per single serving, as stored on the recipe. */
  rawGrams: z.number().nonnegative(),
});
export type RecipeDetailIngredient = z.infer<typeof recipeDetailIngredientSchema>;

/** One part of a meal: the dish, or what is eaten with it. */
export const recipePartSchema = z.object({
  name: z.string().min(1),
  /** Whole pieces in one serving, such as 2 bhakri. */
  pieces: z.number().positive().optional(),
  /** The amount is our own, not from a source. */
  ownAmount: z.boolean().optional(),
  ingredients: z.array(recipeDetailIngredientSchema),
});
export type RecipePart = z.infer<typeof recipePartSchema>;

/** GET /recipes/:id: one recipe, per single serving. With ?sides= everything counts the sides too. */
export const recipeDetailResponseSchema = z.object({
  id: objectIdString,
  name: z.string().min(1),
  cookMinutes: cookMinutesSchema.nullable(),
  steps: recipeStepsSchema,
  /** The main ingredients, with oil and ghee. Masala is left out, but its allergens are in the lists below. */
  ingredients: z.array(recipeDetailIngredientSchema),
  /** Allergens in the dish, also from masala and tempering. */
  allergens: z.array(allergenSchema),
  /** Allergens it may have (for example wheat in hing). The planner treats them as if they are there. */
  mayContain: z.array(allergenSchema),
  /** Make the dish without these, because of this user's allergy. Missing: nothing to leave out. */
  leaveOut: z.array(leaveOutIdSchema).optional(),
  /** This user's allergens that are, or may be, in the dish and cannot be left out. */
  allergyAlert: z.array(allergenSchema).optional(),
  /** This user's diet type, when the dish does not fit it. */
  dietAlert: userDietTypeSchema.optional(),
  nutrition: nutritionPerServingSchema,
  /** The dish and each side, when the meal has sides. `ingredients` has all of them together. */
  parts: z.array(recipePartSchema).optional(),
  /** What the cook may add. Not in the numbers or the grocery list, but its allergens count. */
  optionalItems: z.array(z.string()).optional(),
  source: recipeSourceSchema.optional(),
  /** The user's own dish. `canEdit` is false for an older version that only a saved plan still uses. */
  own: z.object({ canEdit: z.boolean() }).optional(),
  /** Made with plain oil, although the source prefers another one. */
  plainOil: z.boolean().optional(),
});
export type RecipeDetailResponse = z.infer<typeof recipeDetailResponseSchema>;

export interface PortionIngredient {
  foodId: string;
  name: string;
  /** Raw grams for this portion. */
  rawGrams: number;
}

/**
 * Raw grams of each ingredient for a portion (1.5 = one and a half servings).
 * Whole grams, or one decimal below 10 g so small amounts like salt or oil do not round to 0.
 */
export function scaleIngredients(ingredients: readonly RecipeDetailIngredient[], portion: number): PortionIngredient[] {
  return ingredients.map(({ foodId, name, rawGrams }) => {
    const grams = rawGrams * portion;
    return { foodId, name, rawGrams: grams < 10 ? Math.round(grams * 10) / 10 : Math.round(grams) };
  });
}
