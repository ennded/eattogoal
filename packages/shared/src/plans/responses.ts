import { z } from 'zod';
import { macroTargetsSchema } from '../nutrition/schema.js';
import { mealTypeSchema } from '../schemas/enums.js';
import { objectIdString } from '../schemas/ids.js';
import { planMealKindSchema, planStatusSchema } from './schema.js';

// What the API answers. The API builds these objects, the apps read them with the same schemas.

export const planTotalsSchema = z.object({
  kcal: z.number(),
  protein: z.number(),
  carbs: z.number(),
  fat: z.number(),
  costInr: z.number(),
});
export type PlanTotals = z.infer<typeof planTotalsSchema>;

export const planMealResponseSchema = z.object({
  slot: mealTypeSchema,
  kind: planMealKindSchema,
  /** Set for kind "recipe" only. */
  recipeId: objectIdString.nullable(),
  /** Set for kind "side" only. */
  foodId: objectIdString.nullable(),
  name: z.string(),
  portion: z.number(),
  /** For example "3 rotis" or "1½ katori". */
  homeMeasure: z.string(),
  kcal: z.number(),
  protein: z.number(),
  carbs: z.number(),
  fat: z.number(),
  costInr: z.number(),
  isNewRecipe: z.boolean(),
  isTreat: z.boolean(),
  isPinned: z.boolean(),
});
export type PlanMealResponse = z.infer<typeof planMealResponseSchema>;

export const planDayResponseSchema = z.object({
  date: z.iso.date(),
  /** 0 = Monday ... 6 = Sunday */
  weekday: z.number().int().min(0).max(6),
  meals: z.array(planMealResponseSchema),
  /** Recipes and sides. A treat meal is not in here, see treatKcal. */
  totals: planTotalsSchema,
  treatKcal: z.number(),
  proteinMet: z.boolean(),
  checkPassed: z.boolean(),
  warnings: z.array(z.string()),
});
export type PlanDayResponse = z.infer<typeof planDayResponseSchema>;

/** POST /plans, GET /plans/current, POST /plans/:id/swap and POST /plans/:id/approve. */
export const planResponseSchema = z.object({
  id: objectIdString,
  weekStart: z.iso.date(),
  status: planStatusSchema,
  approvedAt: z.iso.datetime().nullable(),
  warnings: z.array(z.string()),
  summary: z.object({
    averages: planTotalsSchema.extend({ treatKcal: z.number() }),
    estimatedGroceryCostInr: z.number(),
    newMealCount: z.number(),
    treatCount: z.number(),
  }),
  days: z.array(planDayResponseSchema).min(1),
});
export type PlanResponse = z.infer<typeof planResponseSchema>;

const mealShareSchema = z.object({ calories: z.number(), protein: z.number() });

/** GET /profile/targets. */
export const targetsResponseSchema = z.object({
  targets: macroTargetsSchema,
  mealSplit: z.object({
    breakfast: mealShareSchema,
    lunch: mealShareSchema,
    snack: mealShareSchema,
    dinner: mealShareSchema,
  }),
});
export type TargetsResponse = z.infer<typeof targetsResponseSchema>;
