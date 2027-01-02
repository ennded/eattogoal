import { Schema, model, Types } from 'mongoose';
import type {
  Allergen,
  DietType,
  MainSideId,
  MealType,
  Region,
  RecipeSeasonings,
  RecipeSource,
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
  /** How to cook it. Empty until the team writes them. */
  steps: string[];
  /** Cooking time in whole minutes. null: not known yet. */
  cookMinutes: number | null;
  /** Masala and tempering that can hide an allergen. null or missing: not recorded, so it counts as having all of them. */
  seasonings?: RecipeSeasonings;
  /** Not planned or suggested any more. Plans that already have the dish still open it. Missing: not hidden. */
  hidden?: boolean;
  /** Eaten with this side at lunch and dinner. Missing: a full meal, a breakfast or a snack. */
  mainSide?: MainSideId;
  /** The same word on two recipes: versions of one dish. */
  sameDish?: string;
  source?: RecipeSource;
  /** Names of what the cook may add. Their foods are in `ingredients` with 0 grams, so allergies and diet count them. */
  optionalItems?: string[];
  /** Made with plain oil, although the source prefers another one. */
  plainOil?: boolean;
  /** Name of a food: planned only for a user who picked it. */
  onlyIfPicked?: string;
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
    steps: { type: [String], default: [] },
    cookMinutes: { type: Number, default: null },
    // Not a plain array: null (not recorded) and [] (none) mean different things.
    seasonings: { type: [{ _id: false, id: { type: String, required: true }, sure: { type: Boolean, required: true } }], default: null },
    hidden: { type: Boolean },
    mainSide: { type: String, enum: ['bhakri', 'poli', 'roti', 'rice'] },
    sameDish: { type: String },
    source: { type: new Schema({ name: { type: String, required: true }, url: { type: String, required: true } }, { _id: false }) },
    optionalItems: { type: [String], default: undefined },
    plainOil: { type: Boolean },
    onlyIfPicked: { type: String },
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
