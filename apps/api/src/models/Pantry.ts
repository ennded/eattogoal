import { Schema, model, type Types } from 'mongoose';

/** What a user has at home. The user edits it by hand: approving a plan or shopping does not change it. */
export interface PantryDocument {
  userId: Types.ObjectId;
  /** Raw grams, one row for each food. */
  items: { foodId: Types.ObjectId; grams: number }[];
}

const pantrySchema = new Schema<PantryDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    items: {
      type: [
        new Schema(
          {
            foodId: { type: Schema.Types.ObjectId, ref: 'Food', required: true },
            grams: { type: Number, required: true, min: 0 },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
  },
  { timestamps: true },
);

export const PantryModel = model<PantryDocument>('Pantry', pantrySchema);
