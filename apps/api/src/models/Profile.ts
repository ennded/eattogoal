import { Schema, model, type Document, type Types } from 'mongoose';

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
}

export interface IProfile extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  // Goals (F4)
  mainGoal: string;
  addOns: string[];
  targetWeightKg?: number;
  targetDate?: Date;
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
  healthAnswersEncrypted?: string;
  // Consents (step 6)
  dataProcessingConsent?: boolean;
  consentedAt?: Date;
  // About-you completion flag
  aboutYouComplete?: boolean;
  // Computed targets
  targets?: ITargets;
  // Weights history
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

const profileSchema = new Schema<IProfile>({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
  // Goals
  mainGoal: { type: String, required: true },
  addOns: [{ type: String }],
  targetWeightKg: { type: Number },
  targetDate: { type: Date },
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
  // Completion
  aboutYouComplete: { type: Boolean, default: false },
  // Targets
  targets: { type: targetsSchema },
  // Weights
  weightsHistory: { type: [weighInSchema], default: [] },
});

export const ProfileModel = model<IProfile>('Profile', profileSchema);
