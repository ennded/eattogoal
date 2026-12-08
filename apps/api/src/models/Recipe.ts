import { Schema, model, Types } from 'mongoose';
import type {
  Allergen,
  DietType,
  MealType,
  Region,
  RecipeStatus,
  RecipeStyle,
} from '@eat2goal/shared';

export interface RecipeDocument {
  name: string;
  ingredients: { foodId: Types.ObjectId; rawGrams: number }[];
  mealTypes: MealType[];
  regions: Region[];
  styles: RecipeStyle[];
  tags: string[];
  servingMeasure: { portionMeasureId: Types.ObjectId; quantity: number };
  status: RecipeStatus;
  computed: {
    nutrition: {
      kcal: number;
      protein: number;
      carbs: number;
      fat: number;
      fibre: number;
    };
    dietType: DietType;
    jainSafe: boolean;
    allergens: Allergen[];
    costPerServing: number;
  };
}

const recipeSchema = new Schema<RecipeDocument>(
  {
    name: { type: String, required: true, trim: true },
    ingredients: [
      {
        _id: false,
        foodId: { type: Schema.Types.ObjectId, ref: 'Food', required: true },
        rawGrams: { type: Number, required: true },
      },
    ],
    mealTypes: { type: [String], required: true },
    regions: { type: [String], required: true },
    styles: { type: [String], required: true },
    tags: { type: [String], default: [] },
    servingMeasure: {
      portionMeasureId: { type: Schema.Types.ObjectId, ref: 'PortionMeasure', required: true },
      quantity: { type: Number, required: true },
    },
    status: { type: String, required: true, default: 'draft' },
    computed: {
      nutrition: {
        kcal: { type: Number, required: true, default: 0 },
        protein: { type: Number, required: true, default: 0 },
        carbs: { type: Number, required: true, default: 0 },
        fat: { type: Number, required: true, default: 0 },
        fibre: { type: Number, required: true, default: 0 },
      },
      dietType: { type: String, required: true, default: 'vegan' },
      jainSafe: { type: Boolean, required: true, default: true },
      allergens: { type: [String], default: [] },
      costPerServing: { type: Number, required: true, default: 0 },
    },
  },
  { timestamps: true },
);

recipeSchema.index({ name: 'text' });
recipeSchema.index({ status: 1 });
recipeSchema.index({ mealTypes: 1 });

export const RecipeModel = model<RecipeDocument>('Recipe', recipeSchema);
