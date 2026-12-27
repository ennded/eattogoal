import { z } from 'zod';
import { sexSchema } from '../nutrition/schema.js';
import { userDietTypeSchema, allergenSchema, regionChoiceSchema, regionSchema, recipeStyleSchema } from '../schemas/enums.js';

export const bodySchema = z.object({
  age: z.number().int().min(18, 'Must be at least 18').max(120),
  sex: sexSchema,
  heightCm: z.number().min(100).max(250),
  weightKg: z.number().min(20).max(300),
});
export type Body = z.infer<typeof bodySchema>;

export const activitySchema = z.object({
  activityLevel: z.enum(['sitting', 'light', 'active', 'very_active']),
  workoutDaysPerWeek: z.number().int().min(0).max(7),
});
export type Activity = z.infer<typeof activitySchema>;

export const foodHabitsSchema = z.object({
  dietType: userDietTypeSchema,
  allergens: z.array(allergenSchema).default([]),
  dislikes: z.array(z.string().max(50)).max(20).default([]),
  foodStyle: recipeStyleSchema,
  region: regionSchema,
});
export type FoodHabits = z.infer<typeof foodHabitsSchema>;

/** PUT /profile/region: only the region. The other food answers stay as they are. */
export const saveRegionRequestSchema = z.strictObject({ region: regionChoiceSchema });
export type SaveRegionRequest = z.infer<typeof saveRegionRequestSchema>;

export const budgetSchema = z.object({
  weeklyBudgetInr: z.number().int().min(500).max(50000),
  householdSize: z.number().int().min(1).max(10),
  treatMealsPerWeek: z.number().int().min(0).max(2),
});
export type Budget = z.infer<typeof budgetSchema>;

/** The lowest weekly budget for each person. Checked when the budget is edited: older, lower budgets keep working. */
export const MIN_WEEKLY_BUDGET_PER_PERSON = 500;
export const minWeeklyBudget = (householdSize: number) => MIN_WEEKLY_BUDGET_PER_PERSON * householdSize;

/** PUT /profile/calories. The API also checks the user's own limits (see calorieRange). */
export const saveCaloriesRequestSchema = z.strictObject({ calories: z.number().int().positive() });

export const consentsSchema = z.object({
  dataProcessing: z.literal(true, 'You must accept data processing to continue'),
});
export type Consents = z.infer<typeof consentsSchema>;

export const aboutYouSchema = bodySchema
  .merge(activitySchema)
  .merge(foodHabitsSchema)
  .merge(budgetSchema)
  .merge(consentsSchema);
export type AboutYou = z.infer<typeof aboutYouSchema>;
