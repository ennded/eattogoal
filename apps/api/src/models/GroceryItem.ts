import { Schema, model, Types } from 'mongoose';
import type { PackUnit, PriceSource } from '@eat2goal/shared';

export interface GroceryItemDocument {
  name: string;
  foodIds: Types.ObjectId[];
  /** `amount` and `unit`: as the admin typed it. `priceInr`: the price of this pack. Missing on items without a saved pack price. */
  packSizes: { label: string; grams: number; amount?: number; unit?: PackUnit; priceInr?: number }[];
  shelfLifeDays: number;
  pricePer100g: number;
  priceSource: PriceSource;
  /** When a person last checked the price. Missing: never, so it counts as a sample. */
  priceCheckedAt?: Date;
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
        amount: Number,
        unit: { type: String, enum: ['g', 'kg', 'ml', 'l', 'piece'] },
        priceInr: Number,
      },
    ],
    shelfLifeDays: { type: Number, required: true },
    pricePer100g: { type: Number, required: true },
    priceSource: { type: String, enum: ['mock', 'manual'], required: true, default: 'manual' },
    priceCheckedAt: Date,
  },
  { timestamps: true },
);

groceryItemSchema.index({ name: 'text' });

export const GroceryItemModel = model<GroceryItemDocument>('GroceryItem', groceryItemSchema);
