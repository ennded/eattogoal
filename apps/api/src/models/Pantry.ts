import { Schema, model, type Types } from 'mongoose';

/** What a user has at home. Only the user changes it: approving a plan or shopping does not. */
export interface PantryDocument {
  userId: Types.ObjectId;
  /** Raw grams, one row for each food. */
  items: {
    foodId: Types.ObjectId;
    grams: number;
    /** The day it was bought, as far as we know. Set when an estimate is confirmed. */
    boughtOn?: Date;
  }[];
  /** The time of the estimate the user last confirmed. Meals and packs up to then are in `items`, so they never count again. */
  countedAt?: Date;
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
            boughtOn: { type: Date },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    countedAt: { type: Date },
  },
  { timestamps: true },
);

export const PantryModel = model<PantryDocument>('Pantry', pantrySchema);
