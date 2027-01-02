import { z } from 'zod';
import { mealTypeSchema } from '../schemas/enums.js';
import { objectIdString } from '../schemas/ids.js';
import { ownDishPortionSchema } from '../ownDishes/schema.js';
import { MAX_WANTED_FOODS } from '../planner/wantedFoods.js';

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

/** All pinned meals: one for each weekday and slot. */
export const pinnedMealsSchema = z
  .array(pinnedMealSchema.strict())
  .max(MAX_PINNED_MEALS)
  .refine((pins) => new Set(pins.map((p) => `${p.weekday}-${p.slot}`)).size === pins.length, {
    message: 'Only one pinned meal for each weekday and slot',
  });

/** The "I avoid" list: Food ids with no repeats. */
export const avoidFoodIdsSchema = z
  .array(objectIdString)
  .max(MAX_AVOID_FOODS)
  // The same id in upper or lower case is the same food.
  .refine((ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length, {
    message: 'The avoid list has a food twice',
  });

/** The "Foods I want" list: Food ids with no repeats, first wish first. */
export const wantFoodIdsSchema = z
  .array(objectIdString)
  .max(MAX_WANTED_FOODS, `Choose at most ${MAX_WANTED_FOODS} foods`)
  .refine((ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length, { message: 'The list has a food twice' });

// ---- Requests. Strict: a client can never send calories, grams or prices. ----

/** PUT /profile/pinned-meals: replaces the whole list. */
export const savePinnedMealsRequestSchema = z.strictObject({ pinnedMeals: pinnedMealsSchema });

/** PUT /profile/avoid-foods: replaces the whole list. */
export const saveAvoidFoodsRequestSchema = z.strictObject({ avoidFoodIds: avoidFoodIdsSchema });

/** POST /plans. Without weekStart the plan starts today. */
export const createPlanRequestSchema = z.strictObject({
  weekStart: z.iso.date().optional(),
  /** The user agreed to a new draft for days that already have an approved plan. That plan stays until the draft is approved. */
  replaceApproved: z.boolean().optional(),
  /** Prefer low-cost dishes. Answers 409 NO_CHEAPER_PLAN when the week does not get cheaper. */
  cheaper: z.boolean().optional(),
});
export type CreatePlanRequest = z.infer<typeof createPlanRequestSchema>;

/** POST /plans/:id/swap. Without recipeId the server picks the best match. `portion`: only for an own dish of the user. */
export const swapMealRequestSchema = z.strictObject({ date: z.iso.date(), slot: mealTypeSchema, recipeId: objectIdString.optional(), portion: ownDishPortionSchema.optional() });

/** POST /plans/:id/dishes adds a dish to a meal. `portion`: only for an own dish of the user. */
export const planDishRequestSchema = z.strictObject({ date: z.iso.date(), slot: mealTypeSchema, recipeId: objectIdString, portion: ownDishPortionSchema.optional() });

/** POST /plans/:id/dishes/remove takes out a dish the user added, or (foodId) a side that is not safe for the user any more. */
export const removeDishRequestSchema = z.union([planDishRequestSchema.omit({ portion: true }), z.strictObject({ date: z.iso.date(), slot: mealTypeSchema, foodId: objectIdString })]);

/** GET /plans/:id/dishes: what may go in place of a dish ("swap") or next to it ("add"). `q` searches in the names, `recipeId` asks for one dish, and
 *  `portion` is for an own dish of the user. */
export const planDishesQuerySchema = z.strictObject({
  date: z.iso.date(),
  slot: mealTypeSchema,
  change: z.enum(['swap', 'add']),
  q: z.string().trim().max(60).optional(),
  recipeId: objectIdString.optional(),
  portion: z.coerce.number().pipe(ownDishPortionSchema).optional(),
});

/** POST /plans/:id/undo: takes back the last change, if the plan did not change again. */
export const undoPlanRequestSchema = z.strictObject({ undoId: objectIdString });

/** POST /plans/:id/approve has no body. */
export const approvePlanRequestSchema = z.strictObject({});

/** POST /recipes/:id/feedback */
export const recipeFeedbackRequestSchema = z
  .strictObject({
    rating: feedbackRatingSchema,
    reason: feedbackReasonSchema.optional(),
    ingredientId: objectIdString.optional(),
  })
  .refine((f) => (f.reason === 'ingredient') === (f.ingredientId !== undefined), {
    path: ['ingredientId'],
    message: 'ingredientId goes together with reason "ingredient"',
  });
