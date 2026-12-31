import { Schema, model } from 'mongoose';
import type { Allergen, DietType, FoodCategory } from '@eat2goal/shared';

export interface FoodDocument {
  name: string;
  /** What users see. Missing: `name`. */
  displayName?: string;
  localNames: string[];
  category: FoodCategory;
  per100g: {
    kcal: number;
    protein: number;
    carbs: number;
    fat: number;
    fibre: number;
  };
  /** Cooked grams from 1 g raw. per100g is always raw. */
  yieldFactor?: number;
  /** Grams in 1 ml, for food sold by volume (milk 1.03). */
  densityGPerMl?: number;
  /** Estimated grams of one piece or one bunch, as sold. */
  gramsPerPiece?: number;
  gramsPerBunch?: number;
  /** The part of the bought weight that is eaten, above 0 and at most 1. Missing: 1. */
  ediblePart?: number;
  dietType: DietType;
  jainSafe: boolean;
  allergens: Allergen[];
  /** Oats with a gluten-free certificate. Missing: oats count as gluten. */
  certifiedGlutenFree?: boolean;
  source: string;
  verified: boolean;
}

const foodSchema = new Schema<FoodDocument>(
  {
    name: { type: String, required: true, trim: true },
    displayName: { type: String, trim: true },
    localNames: { type: [String], default: [] },
    category: { type: String, required: true },
    per100g: {
      kcal: { type: Number, required: true },
      protein: { type: Number, required: true },
      carbs: { type: Number, required: true },
      fat: { type: Number, required: true },
      fibre: { type: Number, required: true },
    },
    yieldFactor: { type: Number, min: 0 },
    densityGPerMl: { type: Number, min: 0 },
    gramsPerPiece: { type: Number, min: 0 },
    gramsPerBunch: { type: Number, min: 0 },
    ediblePart: { type: Number, max: 1, validate: { validator: (part: number) => part > 0, message: 'ediblePart must be above 0' } },
    dietType: { type: String, required: true },
    jainSafe: { type: Boolean, default: false },
    allergens: { type: [String], default: [] },
    certifiedGlutenFree: { type: Boolean },
    source: { type: String, required: true, default: 'ICMR-NIN IFCT 2017' },
    verified: { type: Boolean, default: false },
  },
  { timestamps: true },
);

foodSchema.index({ name: 'text' });
foodSchema.index({ category: 1 });
foodSchema.index({ dietType: 1 });

export const FoodModel = model<FoodDocument>('Food', foodSchema);
