import { z } from 'zod';
import { mealTypeSchema } from '../schemas/enums.js';
import { objectIdString } from '../schemas/ids.js';

/** Most meals a user can pin (7 days x 4 slots). */
export const MAX_PINNED_MEALS = 28;
/** Most foods on the "I avoid" list. */
export const MAX_AVOID_FOODS = 100;

export const feedbackRatingSchema = z.enum(['like', 'dislike', 'never']);
export type FeedbackRating = z.infer<typeof feedbackRatingSchema>;

export const feedbackReasonSchema = z.enum(['taste', 'ingredient', 'too_long', 'too_expensive']);
export type FeedbackReason = z.infer<typeof feedbackReasonSchema>;

export const planStatusSchema = z.enum(['draft', 'approved']);
export type PlanStatus = z.infer<typeof planStatusSchema>;

/** A planned meal is a recipe, a simple protein side (built from a Food), or a treat meal (no recipe). */
export const planMealKindSchema = z.enum(['recipe', 'side', 'treat']);
export type PlanMealKind = z.infer<typeof planMealKindSchema>;

/** A pinned meal: this recipe goes on this weekday (0 = Monday ... 6 = Sunday) and slot every week. */
export const pinnedMealSchema = z.object({
  recipeId: objectIdString,
  weekday: z.number().int().min(0).max(6),
  slot: mealTypeSchema,
});
export type PinnedMeal = z.infer<typeof pinnedMealSchema>;

/** The "I avoid" list: Food ids with no repeats. */
export const avoidFoodIdsSchema = z
  .array(objectIdString)
  .max(MAX_AVOID_FOODS)
  // The same id in upper or lower case is the same food.
  .refine((ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length, {
    message: 'The avoid list has a food twice',
  });
