import { Schema, model, Types } from 'mongoose';
import type { MealType } from '@eat2goal/shared';

export interface MealHistoryDocument {
  userId: Types.ObjectId;
  /** The approved plan this row came from. */
  planId: Types.ObjectId;
  /** UTC midnight of the day the meal is planned for. */
  date: Date;
  slot: MealType;
  recipeId: Types.ObjectId;
  portion: number;
}

const mealHistorySchema = new Schema<MealHistoryDocument>({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  planId: { type: Schema.Types.ObjectId, ref: 'MealPlan', required: true },
  date: { type: Date, required: true },
  slot: { type: String, enum: ['breakfast', 'lunch', 'snack', 'dinner'], required: true },
  recipeId: { type: Schema.Types.ObjectId, ref: 'Recipe', required: true },
  portion: { type: Number, required: true, min: 0 },
});

// One row per user, day, slot and recipe: approving a plan twice cannot write the same meal twice.
mealHistorySchema.index({ userId: 1, date: 1, slot: 1, recipeId: 1 }, { unique: true });
mealHistorySchema.index({ userId: 1, date: -1 });
mealHistorySchema.index({ planId: 1 });

export const MealHistoryModel = model<MealHistoryDocument>('MealHistory', mealHistorySchema);
