export { computeRecipeNutrition } from './computeRecipeNutrition.js';
export { isJainExcludedFood, jainExclusionFor, JAIN_EXCLUDED_FOODS } from './jainGuard.js';
export type {
  ComputedRecipeNutrition,
  FoodNutritionSource,
  RecipeIngredientInput,
} from './computeRecipeNutrition.js';

export * from './constants.js';

export {
  sexSchema,
  activityLevelSchema,
  mainGoalSchema,
  proteinAddOnSchema,
  profileInputSchema,
  weighInSchema,
  macroTargetsSchema,
  calorieTargetSchema,
  nutritionTargetsSchema,
  dayTargetSchema,
  plannedDishSchema,
  plannedMealSchema,
  plannedDaySchema,
  weekPlanSchema,
  checkPlanTargetsSchema,
  checkPlanPrefsSchema,
  checkPlanResultSchema,
} from './schema.js';
export type {
  Sex,
  ActivityLevel,
  MainGoal,
  ProteinAddOn,
  ProfileInput,
  WeighIn,
  MacroTargets,
  CalorieTarget,
  NutritionTargets,
  DayTarget,
  PlannedDish,
  PlannedMeal,
  PlannedDay,
  WeekPlan,
  CheckPlanTargets,
  CheckPlanPrefs,
  CheckPlanResult,
} from './schema.js';

export { bmr } from './bmr.js';
export { tdee } from './tdee.js';
export { goalCalories } from './goalCalories.js';
export { proteinTarget } from './proteinTarget.js';
export { macroTargets } from './macroTargets.js';
export { mealSplit } from './mealSplit.js';
export type { MealShare, MealSplit } from './mealSplit.js';
export { workoutDayAdjust } from './workoutDayAdjust.js';
export { weeklyAdjustment } from './weeklyAdjustment.js';
export type { WeeklyAdjustmentResult } from './weeklyAdjustment.js';
export { checkPlan } from './checkPlan.js';
export { calculateTargets } from './calculateTargets.js';
