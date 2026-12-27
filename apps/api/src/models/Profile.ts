import { Schema, model, type Document, type Types } from 'mongoose';
import { MAX_AVOID_FOODS, MAX_NAME_LENGTH, MAX_PINNED_MEALS, type MealType } from '@eat2goal/shared';

export interface IWeighIn {
  date: Date;
  weightKg: number;
}

export interface ITargets {
  calcVersion: string;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  bmr: number;
  tdee: number;
  /** The calculated calories, before the user's own change. Missing: the user has not changed them. */
  baseCalories?: number;
  /** The user's change no longer fitted after new answers and was removed. True until the user saves calories. */
  calorieChangeReset?: boolean;
}

export interface IPinnedMeal {
  recipeId: Types.ObjectId;
  /** 0 = Monday ... 6 = Sunday */
  weekday: number;
  slot: MealType;
}

export interface IProfile extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  // Goals (F4)
  mainGoal: string;
  addOns: string[];
  targetWeightKg?: number;
  targetDate?: Date;
  /** What the app calls the user. Optional. Never sent to the AI. */
  name?: string;
  // Body (step 1)
  age?: number;
  sex?: string;
  heightCm?: number;
  weightKg?: number;
  // Activity (step 2)
  activityLevel?: string;
  workoutDaysPerWeek?: number;
  // Food habits (step 3)
  dietType?: string;
  allergens?: string[];
  dislikes?: string[];
  foodStyle?: string;
  region?: string;
  // Budget & household (step 4)
  weeklyBudgetInr?: number;
  householdSize?: number;
  treatMealsPerWeek?: number;
  // Health check (step 5)
  healthEligible?: boolean;
  /** Old answers, saved before the health check became one yes/no. Never written now. */
  healthAnswersEncrypted?: string;
  // Consents (step 6)
  dataProcessingConsent?: boolean;
  consentedAt?: Date;
  // Meal planner: pinned meals and the "I avoid" list (Food ids)
  pinnedMeals: IPinnedMeal[];
  avoidFoodIds: Types.ObjectId[];
  // About-you completion flag
  aboutYouComplete?: boolean;
  // Computed targets
  targets?: ITargets;
  /** The weight log: one entry for each day in India. */
  weightsHistory: IWeighIn[];
}

const targetsSchema = new Schema<ITargets>(
  {
    calcVersion: { type: String, required: true },
    calories: { type: Number, required: true },
    protein: { type: Number, required: true },
    fat: { type: Number, required: true },
    carbs: { type: Number, required: true },
    bmr: { type: Number, required: true },
    tdee: { type: Number, required: true },
    baseCalories: { type: Number },
    calorieChangeReset: { type: Boolean },
  },
  { _id: false },
);

const weighInSchema = new Schema<IWeighIn>(
  {
    date: { type: Date, required: true },
    weightKg: { type: Number, required: true },
  },
  { _id: false },
);

const pinnedMealSchema = new Schema<IPinnedMeal>(
  {
    recipeId: { type: Schema.Types.ObjectId, ref: 'Recipe', required: true },
    weekday: { type: Number, required: true, min: 0, max: 6, validate: Number.isInteger },
    slot: { type: String, enum: ['breakfast', 'lunch', 'snack', 'dinner'], required: true },
  },
  { _id: false },
);

const profileSchema = new Schema<IProfile>({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
  // Goals
  mainGoal: { type: String, required: true },
  addOns: [{ type: String }],
  targetWeightKg: { type: Number },
  targetDate: { type: Date },
  name: { type: String, trim: true, maxlength: MAX_NAME_LENGTH },
  // Body
  age: { type: Number },
  sex: { type: String },
  heightCm: { type: Number },
  weightKg: { type: Number },
  // Activity
  activityLevel: { type: String },
  workoutDaysPerWeek: { type: Number },
  // Food habits
  dietType: { type: String },
  allergens: [{ type: String }],
  dislikes: [{ type: String }],
  foodStyle: { type: String },
  region: { type: String },
  // Budget
  weeklyBudgetInr: { type: Number },
  householdSize: { type: Number },
  treatMealsPerWeek: { type: Number },
  // Health
  healthEligible: { type: Boolean },
  healthAnswersEncrypted: { type: String, select: false },
  // Consents
  dataProcessingConsent: { type: Boolean },
  consentedAt: { type: Date },
  // Meal planner
  pinnedMeals: {
    type: [pinnedMealSchema],
    default: [],
    validate: [
      { validator: (pins: IPinnedMeal[]) => pins.length <= MAX_PINNED_MEALS, message: `At most ${MAX_PINNED_MEALS} pinned meals` },
      {
        // One pin for each weekday and slot
        validator: (pins: IPinnedMeal[]) => new Set(pins.map((p) => `${p.weekday}-${p.slot}`)).size === pins.length,
        message: 'Only one pinned meal for each weekday and slot',
      },
    ],
  },
  avoidFoodIds: {
    type: [{ type: Schema.Types.ObjectId, ref: 'Food' }],
    default: [],
    validate: [
      { validator: (ids: Types.ObjectId[]) => ids.length <= MAX_AVOID_FOODS, message: `At most ${MAX_AVOID_FOODS} foods in the avoid list` },
      { validator: (ids: Types.ObjectId[]) => new Set(ids.map(String)).size === ids.length, message: 'The avoid list has a food twice' },
    ],
  },
  // Completion
  aboutYouComplete: { type: Boolean, default: false },
  // Targets
  targets: { type: targetsSchema },
  // Weights
  weightsHistory: { type: [weighInSchema], default: [] },
});

export const ProfileModel = model<IProfile>('Profile', profileSchema);
