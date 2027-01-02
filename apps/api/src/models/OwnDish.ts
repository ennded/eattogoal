import { Schema, model, Types } from 'mongoose';
import type { AmountUnit, Masala, MealType } from '@eat2goal/shared';
import type { RecipeDocument } from './Recipe.js';

/**
 * A dish one user made. Read it only with the user's id (services/ownDishes/ownDishStore.ts). Its content never changes:
 * an edit saves a new dish and hides this one, so a plan that has it keeps its meals and groceries.
 */
export interface OwnDishDocument {
  userId: Types.ObjectId;
  name: string;
  mealTypes: MealType[];
  servings: number;
  /** What the user typed, for the whole recipe. */
  items: { foodId: Types.ObjectId; amount: number; unit: AmountUnit }[];
  masala: Masala;
  /** Raw grams for one serving, worked out from `items`. */
  ingredients: RecipeDocument['ingredients'];
  /** For one serving, as on a recipe. */
  computed: RecipeDocument['computed'];
  /** Edited or deleted. It is there only for the plans that have it. */
  hidden?: boolean;
  /** Of the request that saved it, so a second try of the same request saves nothing. */
  saveKey: string;
  createdAt: Date;
  updatedAt: Date;
}

const num = { type: Number, required: true } as const;

const ownDishSchema = new Schema<OwnDishDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, trim: true },
    mealTypes: { type: [String], required: true },
    servings: num,
    items: [{ _id: false, foodId: { type: Schema.Types.ObjectId, ref: 'Food', required: true }, amount: num, unit: { type: String, required: true } }],
    masala: { type: Schema.Types.Mixed, required: true },
    ingredients: [{ _id: false, foodId: { type: Schema.Types.ObjectId, ref: 'Food', required: true }, rawGrams: num }],
    computed: {
      nutrition: { kcal: num, protein: num, carbs: num, fat: num, fibre: num },
      dietType: { type: String, required: true },
      jainSafe: { type: Boolean, required: true },
      allergens: { type: [String], default: [] },
      costPerServing: num,
    },
    hidden: { type: Boolean },
    saveKey: { type: String, required: true },
  },
  // `masala` is often {}: no question was answered. Without this Mongoose would not save it.
  { timestamps: true, minimize: false },
);

ownDishSchema.index({ userId: 1, saveKey: 1 }, { unique: true });
ownDishSchema.index({ 'ingredients.foodId': 1 });

export const OwnDishModel = model<OwnDishDocument>('OwnDish', ownDishSchema);
