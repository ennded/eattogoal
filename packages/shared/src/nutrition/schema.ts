import { z } from 'zod';
import { dietTypeSchema, allergenSchema, mealTypeSchema } from '../schemas/enums.js';

export const sexSchema = z.enum(['male', 'female', 'other', 'prefer_not_to_say']);
export type Sex = z.infer<typeof sexSchema>;

export const activityLevelSchema = z.enum(['sitting', 'light', 'active', 'very_active']);
export type ActivityLevel = z.infer<typeof activityLevelSchema>;

export const mainGoalSchema = z.enum(['lose', 'gain', 'build_muscle', 'eat_healthy']);
export type MainGoal = z.infer<typeof mainGoalSchema>;

export const proteinAddOnSchema = z.enum(['more_protein']);
export type ProteinAddOn = z.infer<typeof proteinAddOnSchema>;

export const profileInputSchema = z.object({
  sex: sexSchema,
  weightKg: z.number().positive(),
  heightCm: z.number().positive(),
  age: z.number().positive(),
  activity: activityLevelSchema,
  mainGoal: mainGoalSchema,
  addOns: z.array(proteinAddOnSchema).default([]),
  indianAdjustment: z.boolean().default(false),
});
export type ProfileInput = z.infer<typeof profileInputSchema>;

export const weighInSchema = z.object({
  date: z.string(),
  weightKg: z.number().positive(),
});
export type WeighIn = z.infer<typeof weighInSchema>;

export const macroTargetsSchema = z.object({
  calories: z.number(),
  protein: z.number(),
  fat: z.number(),
  carbs: z.number(),
});
export type MacroTargets = z.infer<typeof macroTargetsSchema>;

export const calorieTargetSchema = z.object({
  calories: z.number(),
  floorApplied: z.boolean(),
});
export type CalorieTarget = z.infer<typeof calorieTargetSchema>;

export const nutritionTargetsSchema = z.object({
  calcVersion: z.string(),
  bmr: z.number(),
  tdee: z.number(),
  calories: z.number(),
  floorApplied: z.boolean(),
  protein: z.number(),
  fat: z.number(),
  carbs: z.number(),
});
export type NutritionTargets = z.infer<typeof nutritionTargetsSchema>;

export const dayTargetSchema = z.object({
  calories: z.number(),
  protein: z.number(),
  carbs: z.number(),
  fat: z.number(),
});
export type DayTarget = z.infer<typeof dayTargetSchema>;

export const plannedDishSchema = z.object({
  recipeId: z.string(),
  dietType: dietTypeSchema,
  allergens: z.array(allergenSchema),
  price: z.number().nonnegative(),
});
export type PlannedDish = z.infer<typeof plannedDishSchema>;

export const plannedMealSchema = z.object({
  mealType: mealTypeSchema,
  dish: plannedDishSchema,
});
export type PlannedMeal = z.infer<typeof plannedMealSchema>;

export const plannedDaySchema = z.object({
  calories: z.number(),
  protein: z.number(),
  fat: z.number(),
  meals: z.array(plannedMealSchema),
});
export type PlannedDay = z.infer<typeof plannedDaySchema>;

export const weekPlanSchema = z.object({
  days: z.array(plannedDaySchema).length(7),
});
export type WeekPlan = z.infer<typeof weekPlanSchema>;

export const checkPlanTargetsSchema = z.object({
  calories: z.number(),
  floor: z.number(),
  protein: z.number(),
});
export type CheckPlanTargets = z.infer<typeof checkPlanTargetsSchema>;

export const checkPlanPrefsSchema = z.object({
  dietType: dietTypeSchema,
  allergens: z.array(allergenSchema),
  dislikedRecipeIds: z.array(z.string()),
  weeklyBudget: z.number().nonnegative(),
});
export type CheckPlanPrefs = z.infer<typeof checkPlanPrefsSchema>;

export const checkPlanResultSchema = z.object({
  pass: z.boolean(),
  failedRules: z.array(z.string()),
});
export type CheckPlanResult = z.infer<typeof checkPlanResultSchema>;
