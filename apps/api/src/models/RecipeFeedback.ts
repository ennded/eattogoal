import { Schema, model, Types } from 'mongoose';
import type { FeedbackRating, FeedbackReason } from '@eat2goal/shared';

export interface RecipeFeedbackDocument {
  userId: Types.ObjectId;
  recipeId: Types.ObjectId;
  rating: FeedbackRating;
  reason?: FeedbackReason;
  /** A Food in the recipe the user does not want. Only with reason "ingredient". */
  ingredientId?: Types.ObjectId;
  /** The dislike date: the 42-day pause counts from here. */
  createdAt: Date;
}

const recipeFeedbackSchema = new Schema<RecipeFeedbackDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    recipeId: { type: Schema.Types.ObjectId, ref: 'Recipe', required: true },
    rating: { type: String, enum: ['like', 'dislike', 'never'], required: true },
    reason: { type: String, enum: ['taste', 'ingredient', 'too_long', 'too_expensive'] },
    ingredientId: { type: Schema.Types.ObjectId, ref: 'Food' },
  },
  // Feedback is never edited: a new row is added, and the newest row per recipe counts.
  { timestamps: { createdAt: true, updatedAt: false } },
);

recipeFeedbackSchema.pre('validate', function () {
  const feedback = this as unknown as RecipeFeedbackDocument & { invalidate: (path: string, message: string) => void };
  if (feedback.reason === 'ingredient' && !feedback.ingredientId) {
    feedback.invalidate('ingredientId', 'Reason "ingredient" needs an ingredientId');
  }
  if (feedback.reason !== 'ingredient' && feedback.ingredientId) {
    feedback.invalidate('ingredientId', 'ingredientId is only allowed with reason "ingredient"');
  }
});

// The newest feedback of a user for a recipe, and the newest feedback of a user.
recipeFeedbackSchema.index({ userId: 1, recipeId: 1, createdAt: -1 });
recipeFeedbackSchema.index({ userId: 1, createdAt: -1 });

export const RecipeFeedbackModel = model<RecipeFeedbackDocument>('RecipeFeedback', recipeFeedbackSchema);
