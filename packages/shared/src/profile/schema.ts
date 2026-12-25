import { z } from 'zod';
import { sexSchema } from '../nutrition/schema.js';
import { userDietTypeSchema, allergenSchema, regionSchema, recipeStyleSchema } from '../schemas/enums.js';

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

export const budgetSchema = z.object({
  weeklyBudgetInr: z.number().int().min(500).max(50000),
  householdSize: z.number().int().min(1).max(10),
  treatMealsPerWeek: z.number().int().min(0).max(2),
});
export type Budget = z.infer<typeof budgetSchema>;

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
