import { z } from 'zod';
import { avoidFoodIdsSchema, wantFoodIdsSchema } from '../plans/schema.js';
import { objectIdString } from '../schemas/ids.js';
import { allergenSchema, userDietTypeSchema } from '../schemas/enums.js';
import { bodySchema, foodHabitsSchema } from './schema.js';

// Editing the profile after About you, and the weight log.

export const MAX_NAME_LENGTH = 40;
/** Optional. An empty name removes it. Never sent to the AI. */
export const profileNameSchema = z.string().trim().max(MAX_NAME_LENGTH, `Use at most ${MAX_NAME_LENGTH} letters`);

/** PUT /profile/body. Without `name` the saved name stays. */
export const saveBodyRequestSchema = bodySchema.extend({ name: profileNameSchema.optional() });
export type SaveBodyRequest = z.infer<typeof saveBodyRequestSchema>;

/** PUT /profile/food-habits. Without `avoidFoodIds` or `wantFoodIds` the saved list stays. */
export const saveFoodHabitsRequestSchema = foodHabitsSchema.extend({ avoidFoodIds: avoidFoodIdsSchema.optional(), wantFoodIds: wantFoodIdsSchema.optional() });
export type SaveFoodHabitsRequest = z.infer<typeof saveFoodHabitsRequestSchema>;

/** POST /profile/weights: today's weight. The server sets the day. The same limits as in About you. */
export const logWeightRequestSchema = z.strictObject({ weightKg: bodySchema.shape.weightKg });

export const weightEntrySchema = z.object({
  /** The day in India. */
  date: z.iso.date(),
  weightKg: z.number(),
});
export type WeightEntry = z.infer<typeof weightEntrySchema>;

/** GET /profile/weights: one entry for each day, oldest first. */
export const weightLogResponseSchema = z.object({ weights: z.array(weightEntrySchema) });
export type WeightLogResponse = z.infer<typeof weightLogResponseSchema>;

/** The daily calories before and after a saved change. */
export const calorieChangeSchema = z.object({ before: z.number(), after: z.number() });
export type CalorieChange = z.infer<typeof calorieChangeSchema>;

/** A smaller change of the daily calories is saved, but no new plan is offered for it. */
export const NEW_PLAN_CALORIE_CHANGE = 50;
export const caloriesNeedNewPlan = (before: number, after: number) => Math.abs(after - before) >= NEW_PLAN_CALORIE_CHANGE;

/** GET /foods?search= finds foods for the "I avoid" list. */
export const MIN_FOOD_SEARCH = 2;
export const foodSearchQuerySchema = z.union([
  z.strictObject({ search: z.string().trim().min(MIN_FOOD_SEARCH).max(60) }),
  /** The names of foods on the list: ids with commas between them. */
  z.strictObject({ ids: z.string().max(3000).transform((text) => text.split(',')).pipe(avoidFoodIdsSchema) }),
]);

export const foodChoiceSchema = z.object({ id: objectIdString, name: z.string() });
export type FoodChoice = z.infer<typeof foodChoiceSchema>;
export const foodChoicesResponseSchema = z.object({ foods: z.array(foodChoiceSchema) });

/**
 * POST /foods/wanted: foods for "Foods I want", with why one cannot be picked. The answers on the screen go along, because they
 * may not be saved yet. POST, so that allergies are never in an address or a log.
 */
export const wantedFoodsRequestSchema = z
  .strictObject({
    search: z.string().trim().min(MIN_FOOD_SEARCH).max(60).optional(),
    ids: wantFoodIdsSchema.optional(),
    dietType: userDietTypeSchema,
    allergens: z.array(allergenSchema).max(20),
    avoidFoodIds: avoidFoodIdsSchema,
  })
  .refine((body) => (body.search === undefined) !== (body.ids === undefined), { message: 'Send search or ids' });
export type WantedFoodsRequest = z.infer<typeof wantedFoodsRequestSchema>;

/** allergen, diet, avoided: against the user's answers. no_dish: we have no dish with it that the user may eat. */
export const wantedFoodSchema = foodChoiceSchema.extend({ blocked: z.enum(['allergen', 'diet', 'avoided', 'no_dish']).nullable() });
export type WantedFood = z.infer<typeof wantedFoodSchema>;
export const wantedFoodsResponseSchema = z.object({ foods: z.array(wantedFoodSchema) });
