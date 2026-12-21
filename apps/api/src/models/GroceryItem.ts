import { Schema, model, Types } from 'mongoose';
import type { PriceSource } from '@eat2goal/shared';

export interface GroceryItemDocument {
  name: string;
  foodIds: Types.ObjectId[];
  packSizes: { label: string; grams: number }[];
  shelfLifeDays: number;
  pricePer100g: number;
  priceSource: PriceSource;
}

const groceryItemSchema = new Schema<GroceryItemDocument>(
  {
    name: { type: String, required: true, trim: true },
    foodIds: [{ type: Schema.Types.ObjectId, ref: 'Food' }],
    packSizes: [
      {
        _id: false,
        label: { type: String, required: true },
        grams: { type: Number, required: true },
      },
    ],
    shelfLifeDays: { type: Number, required: true },
    pricePer100g: { type: Number, required: true },
    priceSource: { type: String, enum: ['mock', 'manual'], required: true, default: 'manual' },
  },
  { timestamps: true },
);

groceryItemSchema.index({ name: 'text' });

export const GroceryItemModel = model<GroceryItemDocument>('GroceryItem', groceryItemSchema);
