import { z } from 'zod';

export const mainGoalCardSchema = z.enum(['lose', 'gain', 'build_muscle', 'eat_healthy']);
export type MainGoalCard = z.infer<typeof mainGoalCardSchema>;

export const addOnCardSchema = z.enum(['more_protein', 'budget', 'quick_meals', 'home_style']);
export type AddOnCard = z.infer<typeof addOnCardSchema>;

export const goalSafetySchema = z.enum(['ok', 'adjusted', 'see_doctor']);
export type GoalSafety = z.infer<typeof goalSafetySchema>;

// 1 main goal + 0–2 add-ons = 1–3 total cards. lose+gain cannot coexist because
// only one field holds a main goal and add-ons are a different enum.
export const goalSelectionSchema = z.object({
  mainGoal: mainGoalCardSchema,
  addOns: z.array(addOnCardSchema).max(2),
});
export type GoalSelection = z.infer<typeof goalSelectionSchema>;

export const customGoalResultSchema = z.object({
  mainGoal: mainGoalCardSchema,
  addOns: z.array(addOnCardSchema),
  targetWeightKg: z.number().positive().optional(),
  targetDate: z.string().optional(),
  safety: goalSafetySchema,
});
export type CustomGoalResult = z.infer<typeof customGoalResultSchema>;

export const saveGoalsRequestSchema = goalSelectionSchema;
export type SaveGoalsRequest = GoalSelection;
