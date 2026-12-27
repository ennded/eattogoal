import type { Sex, MainGoal, ActivityLevel, ProteinAddOn } from './schema.js';

/** Bump this whenever the formulas below change, so stored plans can be re-checked against new logic. */
export const CALC_VERSION = '1.0.0';

/** Mifflin-St Jeor sex constant. "other" and "prefer_not_to_say" use the average of male and female. */
export const BMR_SEX_CONSTANT: Record<Sex, number> = {
  male: 5,
  female: -161,
  other: (5 + -161) / 2,
  prefer_not_to_say: (5 + -161) / 2,
};

/** Multiplier applied to BMR when the Indian-adjustment flag is on. */
export const BMR_INDIAN_ADJUSTMENT_FACTOR = 0.95;

export const ACTIVITY_MULTIPLIER: Record<ActivityLevel, number> = {
  sitting: 1.2,
  light: 1.375,
  active: 1.55,
  very_active: 1.725,
};

/** Fraction of TDEE added/removed for each goal, before the kcal cap is applied. */
export const GOAL_ADJUSTMENT_PERCENT: Record<MainGoal, number> = {
  lose: -0.2,
  gain: 0.15,
  build_muscle: 0.1,
  eat_healthy: 0,
};

/** Max kcal (absolute) the goal adjustment may move calories by, before rounding. */
export const GOAL_ADJUSTMENT_CAP_KCAL: Record<MainGoal, number> = {
  lose: 500,
  gain: 500,
  build_muscle: 300,
  eat_healthy: 0,
};

export const GOAL_CALORIE_ROUNDING = 10;

export const CALORIE_FLOOR: Record<Sex, number> = {
  female: 1200,
  male: 1500,
  other: 1350,
  prefer_not_to_say: 1350,
};

export const PROTEIN_G_PER_KG: Record<MainGoal, number> = {
  eat_healthy: 1.0,
  lose: 1.4,
  gain: 1.2,
  build_muscle: 1.6,
};

export const PROTEIN_ADD_ON_G_PER_KG: Record<ProteinAddOn, number> = {
  more_protein: 0.2,
};

export const PROTEIN_G_PER_KG_CAP = 2.0;
export const PROTEIN_G_PER_KG_FLOOR = 0.83;

/** Above this BMI, protein is calculated off the weight that would give this BMI instead of actual weight. */
export const PROTEIN_BMI_CAP = 24.9;

/** Below this BMI we make no weight-loss plans. */
export const LOW_WEIGHT_BMI = 18.5;

export const FAT_PERCENT_OF_CALORIES = 0.25;

export const KCAL_PER_GRAM = {
  protein: 4,
  carbs: 4,
  fat: 9,
} as const;

/** Share of daily calories / protein each meal gets. Each column must sum to 1. */
export const MEAL_SPLIT_PERCENT = {
  breakfast: { calories: 0.25, protein: 0.25 },
  lunch: { calories: 0.35, protein: 0.3 },
  snack: { calories: 0.1, protein: 0.15 },
  dinner: { calories: 0.3, protein: 0.3 },
} as const;

/** Fraction of a workout day's base calories shifted in as extra carbs; offset from non-workout days. */
export const WORKOUT_DAY_CARB_BUMP_PERCENT = 0.1;

/** Expected weight change per week for each goal, used to judge whether the user is "off pace". */
export const WEEKLY_PACE_KG: Record<MainGoal, number> = {
  lose: -0.5,
  gain: 0.3,
  build_muscle: 0.25,
  eat_healthy: 0,
};

/** A week counts as "off pace" if actual change is less than this fraction of the expected pace (or the wrong direction). */
export const OFF_PACE_FRACTION = 0.5;

export const WEEKLY_ADJUSTMENT_KCAL = 100;

/** A single week's weight change beyond this magnitude is flagged for user confirmation. */
export const LARGE_WEEKLY_CHANGE_KG = 2;

export const CHECK_PLAN_CALORIE_TOLERANCE_PERCENT = 0.1;
export const CHECK_PLAN_PROTEIN_MIN_PERCENT = 0.95;
export const CHECK_PLAN_FAT_PERCENT_RANGE = { min: 0.2, max: 0.3 };
export const CHECK_PLAN_MAX_WEEKLY_REPEATS = 2;
