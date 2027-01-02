import { z } from 'zod';
import { macroTargetsSchema } from '../nutrition/schema.js';
import { leaveOutIdSchema } from '../nutrition/leaveOut.js';
import { allergenSchema, mealSideSchema, mealTypeSchema, userDietTypeSchema } from '../schemas/enums.js';
import { objectIdString } from '../schemas/ids.js';
import { groceryListResponseSchema, groceryPreviewResponseSchema } from '../grocery/responses.js';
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
  /** What is eaten with the dish. It is in the name and in all numbers. Missing: the dish alone. */
  sides: z.array(mealSideSchema).optional(),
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
  /** An extra dish the user added to this meal. Missing on the planned dish. */
  isAdded: z.boolean().optional(),
  /** The user's own dish. Missing on a recipe of ours. */
  isOwn: z.boolean().optional(),
  /** Make the dish without these, because of this user's allergy. Missing: nothing to leave out. */
  leaveOut: z.array(leaveOutIdSchema).optional(),
  /** This user's allergens that are, or may be, in the dish and cannot be left out. Only on a plan older than the allergy. */
  allergyAlert: z.array(allergenSchema).optional(),
  /** This user's diet type, when the dish does not fit it (any more). Only on a plan older than the change. */
  dietAlert: userDietTypeSchema.optional(),
});
export type PlanMealResponse = z.infer<typeof planMealResponseSchema>;

/** One reason why a day misses its targets. The gap (g of protein, or kcal) is left out when it is not known. */
export const planDayMissSchema = z.object({
  rule: z.enum(['protein', 'calories', 'fat', 'budget', 'other']),
  direction: z.enum(['low', 'high']).optional(),
  amount: z.number().optional(),
});
export type PlanDayMiss = z.infer<typeof planDayMissSchema>;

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
  /** Empty when the day meets its targets. */
  misses: z.array(planDayMissSchema).optional(),
  warnings: z.array(z.string()),
});
export type PlanDayResponse = z.infer<typeof planDayResponseSchema>;

/** The targets and the budget a plan was built with. */
export const planBuiltWithSchema = macroTargetsSchema.extend({ weeklyBudgetInr: z.number() });
export type PlanBuiltWith = z.infer<typeof planBuiltWithSchema>;

/** POST /plans, POST /plans/:id/swap and POST /plans/:id/approve. */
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
  /** Missing on plans that were built before this was saved. */
  builtWith: planBuiltWithSchema.optional(),
  /** The grocery total when the plan was made, and the budget it was made for. Above the budget: the lowest total we found. */
  groceryAtBuild: z.object({ totalInr: z.number(), budgetInr: z.number() }).optional(),
  /** An approved plan whose dishes can be changed from tomorrow on. Missing on plans that were approved before this existed. */
  canChange: z.boolean().optional(),
  /** Own dishes of the plan before this draft. A new plan never has them: the user adds them again. */
  ownDishesLeftOut: z.array(z.string()).optional(),
  /** One line for each food of "Foods I want" that did not fit when the plan was made. */
  wantedNotes: z.array(z.string()).optional(),
});
export type PlanResponse = z.infer<typeof planResponseSchema>;

/** POST /plans/:id/swap, /dishes, /dishes/remove and /undo: the plan and its grocery total, from the same moment. */
export const changedPlanResponseSchema = planResponseSchema.extend({
  /** Takes this change back. Missing when it cannot be taken back, for example because the old dish is not safe any more. */
  undoId: objectIdString.optional(),
  groceryPreview: groceryPreviewResponseSchema,
  /** Approved plans only: the whole grocery list after the change. */
  groceryList: groceryListResponseSchema.optional(),
  /** Approved plans only: what someone who already shopped has to buy now, in raw grams. */
  alsoBuy: z.array(z.object({ foodId: objectIdString, name: z.string(), grams: z.number() })).optional(),
  /** Today's meals after an unsafe dish was swapped, when today is not a day of this plan. */
  today: planDayResponseSchema.optional(),
});
export type ChangedPlanResponse = z.infer<typeof changedPlanResponseSchema>;

/** One dish of GET /plans/:id/dishes, with the day as it would be. */
export const planDishSchema = z.object({
  recipeId: objectIdString,
  name: z.string(),
  /** The user's own dish, so the user chooses the portion. */
  isOwn: z.boolean().optional(),
  homeMeasure: z.string(),
  kcal: z.number(),
  protein: z.number(),
  carbs: z.number(),
  fat: z.number(),
  costInr: z.number(),
  leaveOut: z.array(leaveOutIdSchema).optional(),
  /** Set when the dish can never be chosen here. */
  blocked: z
    .object({
      reason: z.enum(['allergen', 'diet', 'avoided_ingredient', 'never', 'in_meal', 'meal_full', 'same_dish', 'drink_slot', 'juice_limit']),
      /** The user's allergens in the dish, for reason "allergen". */
      allergens: z.array(allergenSchema).optional(),
    })
    .optional(),
  /** The day's totals with this dish. */
  after: planTotalsSchema,
  /** The targets this dish makes worse. It may still be chosen, with a warning. */
  misses: z.array(planDayMissSchema),
  /** The day would be below the lowest safe calories. */
  belowFloor: z.boolean(),
  tooMuchSoya: z.boolean(),
  /** For a fruit juice: the whole fruit, which can be chosen in place of it. */
  wholeFruit: z.object({ recipeId: objectIdString, name: z.string() }).optional(),
});
export type PlanDish = z.infer<typeof planDishSchema>;

/** GET /plans/:id/dishes. */
export const planDishesResponseSchema = z.object({ before: planTotalsSchema, dishes: z.array(planDishSchema) });
export type PlanDishesResponse = z.infer<typeof planDishesResponseSchema>;

/** GET /plans/current. */
export const currentPlanResponseSchema = planResponseSchema.extend({
  /** A draft that will replace this approved plan when the user approves it. Until then this plan stays active. */
  pendingDraft: planResponseSchema.optional(),
  /** Today's meals, when this plan starts later and took over from a plan that still covers today. */
  today: planDayResponseSchema.optional(),
  /** Groceries for this plan were ordered in the app. "open": the order is not finished, or its result is not known. */
  groceryOrder: z.enum(['placed', 'open']).optional(),
});
export type CurrentPlanResponse = z.infer<typeof currentPlanResponseSchema>;

const mealShareSchema = z.object({ calories: z.number(), protein: z.number() });

/** What the user may choose as daily calories (see calorieRange). */
export const calorieRangeSchema = z.object({ base: z.number(), min: z.number(), max: z.number(), floor: z.number() });

/** GET /profile/targets and PUT /profile/calories. */
export const targetsResponseSchema = z.object({
  targets: macroTargetsSchema,
  mealSplit: z.object({
    breakfast: mealShareSchema,
    lunch: mealShareSchema,
    snack: mealShareSchema,
    dinner: mealShareSchema,
  }),
  calorieRange: calorieRangeSchema.optional(),
  /** The user's own calorie change no longer fitted after new answers, so it was removed. True until the user saves calories. */
  calorieChangeReset: z.boolean().optional(),
});
export type TargetsResponse = z.infer<typeof targetsResponseSchema>;
