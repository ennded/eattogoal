import { Schema, model, Types } from 'mongoose';
import type { MealSideId, MealType, PlanBuiltWith, PlanMealKind, PlanStatus } from '@eat2goal/shared';

const DAY_MS = 24 * 60 * 60 * 1000;
const SLOTS: MealType[] = ['breakfast', 'lunch', 'snack', 'dinner'];

export interface PlanMealDocument {
  slot: MealType;
  kind: PlanMealKind;
  /** Set for kind "recipe" only. */
  recipeId?: Types.ObjectId;
  /** Set for kind "side" only (the Food a protein side is built from). */
  foodId?: Types.ObjectId;
  /** What is eaten with the dish. Missing: the dish alone, also on every older plan. */
  sides?: MealSideId[];
  name: string;
  portion: number;
  homeMeasure: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  costInr: number;
  isNewRecipe: boolean;
  isTreat: boolean;
  isPinned: boolean;
  /** An extra dish the user added to this meal. */
  isAdded?: boolean;
  /** The user's own dish: `recipeId` is an OwnDish. */
  isOwn?: boolean;
}

export interface PlanDayTotals {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  costInr: number;
}

export interface PlanDayDocument {
  /** UTC midnight of the day. */
  date: Date;
  /** 0 = Monday ... 6 = Sunday */
  weekday: number;
  meals: PlanMealDocument[];
  totals: PlanDayTotals;
  treatKcal: number;
  proteinMet: boolean;
  checkPassed: boolean;
  failedRules: string[];
  warnings: string[];
  reasons: string[];
}

/** What the approved week needs for the whole household. */
export interface PlanGrocery {
  householdSize: number;
  /** The list also has the food for the rest of this day, from the plan this one took over from. */
  restOfDay?: Date;
  /** One row for each food, in raw grams. */
  needs: GroceryNeedRow[];
  /** The same amounts for each meal of each day, so one changed dish changes only its own. Missing on older plans. */
  byMeal?: { date: Date; slot: MealType; needs: { foodId: Types.ObjectId; rawGrams: number }[] }[];
  /** `needs` at approval. Saved with the first change: the user may have shopped for it. */
  atApproval?: GroceryNeedRow[];
  /** One more with every change, also with Undo. A cart preview from another version is refused. Missing: 0. */
  version?: number;
}

interface GroceryNeedRow {
  foodId: Types.ObjectId;
  name: string;
  rawGrams: number;
}

/** What the plan was before its last change, so Undo puts back exactly that. */
export interface PlanLastChange {
  _id: Types.ObjectId;
  /** The changed day, as it was. */
  day: PlanDayDocument;
  summary: MealPlanDocument['summary'];
  warnings: string[];
  swappedAway: SwappedAway[];
  /** The dish a swap put in. After Undo a one-tap swap does not offer it again. */
  swappedIn?: SwappedAway;
  /** The grocery amounts, on an approved plan. */
  grocery?: PlanGrocery;
}

export interface SwappedAway {
  date: Date;
  slot: MealType;
  recipeId: Types.ObjectId;
}

/** Read and written with services/planner/builtWith.ts only. */
export interface StoredBuiltWith extends Partial<Omit<PlanBuiltWith, 'weeklyBudgetInr'>> {
  weeklyBudgetInr: number;
  /** The target numbers, encrypted. Only a plan from before that has them as plain values. */
  sealed?: string;
}

export interface MealPlanDocument {
  userId: Types.ObjectId;
  /** UTC midnight of the first day of the plan. */
  weekStart: Date;
  /** The random seed the plan was built with, so it can be rebuilt. */
  seed: number;
  status: PlanStatus;
  approvedAt?: Date;
  warnings: string[];
  summary: {
    averages: PlanDayTotals & { treatKcal: number };
    estimatedGroceryCostInr: number;
    newMealCount: number;
    treatCount: number;
  };
  days: PlanDayDocument[];
  /** Recipes the user swapped away from this plan. They count as "skipped" when scoring. */
  swappedAway: SwappedAway[];
  /** Dishes a swap offered and the user took back with Undo. A one-tap swap offers something else. */
  passedOver?: SwappedAway[];
  /** Only while the change can be undone. */
  lastChange?: PlanLastChange;
  /** Saved on approval. Missing on drafts, and on plans that were approved before the grocery list existed. */
  grocery?: PlanGrocery;
  /**
   * Today, after a dish that is not safe any more was swapped, when today is a day of the plan before this one. Kept here so
   * the meal and the grocery list change in one write.
   */
  keptDay?: PlanDayDocument;
  /** The targets and budget this plan was built with. Missing on older plans. */
  builtWith?: StoredBuiltWith;
  /** The grocery total when the plan was made, and the budget it was made for. Missing on older plans. */
  groceryAtBuild?: { totalInr: number; budgetInr: number };
  /**
   * The approved plan this one takes over from. It counts only when THIS plan is approved: so approving is one write that
   * switches the plan and its grocery list together, and there are never two active plans, or none.
   */
  replaces?: Types.ObjectId;
  /** Names of the own dishes in the plan before this one, which a new plan never takes over. */
  ownDishesLeftOut?: string[];
  /** Encrypted, see services/planner/builtWith.ts: the lines about "Foods I want" that did not fit. */
  wantedNotes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const num = { type: Number, required: true } as const;

const mealSchema = new Schema<PlanMealDocument>(
  {
    slot: { type: String, enum: SLOTS, required: true },
    kind: { type: String, enum: ['recipe', 'side', 'treat'], required: true },
    recipeId: { type: Schema.Types.ObjectId, ref: 'Recipe' },
    foodId: { type: Schema.Types.ObjectId, ref: 'Food' },
    sides: { type: [String], enum: ['bhakri', 'poli', 'roti', 'rice', 'dal', 'curd'], default: undefined },
    name: { type: String, required: true, trim: true },
    portion: num,
    homeMeasure: { type: String, required: true },
    kcal: num,
    protein: num,
    carbs: num,
    fat: num,
    costInr: num,
    isNewRecipe: { type: Boolean, required: true, default: false },
    isTreat: { type: Boolean, required: true, default: false },
    isPinned: { type: Boolean, required: true, default: false },
    isAdded: { type: Boolean },
    isOwn: { type: Boolean },
  },
  { _id: false },
);

// A meal must match its kind: a recipe has a recipeId, a side has a foodId, a treat has neither.
mealSchema.pre('validate', function () {
  const meal = this as unknown as PlanMealDocument & { invalidate: (path: string, message: string) => void };
  if (meal.kind === 'recipe') {
    if (!meal.recipeId) meal.invalidate('recipeId', 'A recipe meal needs a recipeId');
    if (meal.foodId) meal.invalidate('foodId', 'A recipe meal cannot have a foodId');
    if (meal.isTreat) meal.invalidate('isTreat', 'A recipe meal is not a treat');
  } else if (meal.kind === 'side') {
    if (!meal.foodId) meal.invalidate('foodId', 'A side meal needs a foodId');
    if (meal.recipeId) meal.invalidate('recipeId', 'A side meal cannot have a recipeId');
    if (meal.isTreat) meal.invalidate('isTreat', 'A side meal is not a treat');
    if (meal.isAdded) meal.invalidate('isAdded', 'Only a recipe can be an added dish');
  } else {
    if (meal.recipeId || meal.foodId) meal.invalidate('recipeId', 'A treat meal has no recipe or food');
    if (!meal.isTreat) meal.invalidate('isTreat', 'A treat meal must have isTreat true');
    if (meal.isNewRecipe || meal.isPinned) meal.invalidate('isNewRecipe', 'A treat meal is never new or pinned');
  }
});

const totalsSchema = new Schema<PlanDayTotals>(
  { kcal: num, protein: num, carbs: num, fat: num, costInr: num },
  { _id: false },
);

const daySchema = new Schema<PlanDayDocument>(
  {
    date: { type: Date, required: true },
    weekday: { type: Number, required: true, min: 0, max: 6, validate: Number.isInteger },
    meals: { type: [mealSchema], default: [] },
    totals: { type: totalsSchema, required: true },
    treatKcal: { type: Number, required: true, default: 0 },
    proteinMet: { type: Boolean, required: true },
    checkPassed: { type: Boolean, required: true },
    failedRules: { type: [String], default: [] },
    warnings: { type: [String], default: [] },
    reasons: { type: [String], default: [] },
  },
  { _id: false },
);

const needsType = [
  {
    _id: false,
    foodId: { type: Schema.Types.ObjectId, ref: 'Food', required: true },
    name: { type: String, required: true },
    rawGrams: { type: Number, required: true, min: 0 },
  },
];

const grocerySchema = new Schema<PlanGrocery>(
  {
    householdSize: { type: Number, required: true, min: 1 },
    restOfDay: { type: Date },
    needs: needsType,
    byMeal: {
      type: [
        {
          _id: false,
          date: { type: Date, required: true },
          slot: { type: String, enum: SLOTS, required: true },
          needs: [{ _id: false, foodId: { type: Schema.Types.ObjectId, ref: 'Food', required: true }, rawGrams: { type: Number, required: true, min: 0 } }],
        },
      ],
      default: undefined,
    },
    atApproval: { type: needsType, default: undefined },
    version: { type: Number },
  },
  { _id: false },
);

const summaryFields = {
  averages: { kcal: num, protein: num, carbs: num, fat: num, costInr: num, treatKcal: num },
  estimatedGroceryCostInr: num,
  newMealCount: num,
  treatCount: num,
};

const swappedSchema = new Schema<SwappedAway>(
  {
    date: { type: Date, required: true },
    slot: { type: String, enum: SLOTS, required: true },
    recipeId: { type: Schema.Types.ObjectId, ref: 'Recipe', required: true },
  },
  { _id: false },
);

const lastChangeSchema = new Schema<PlanLastChange>({
  day: { type: daySchema, required: true },
  summary: summaryFields,
  warnings: { type: [String], default: [] },
  swappedAway: { type: [swappedSchema], default: [] },
  swappedIn: { type: swappedSchema },
  grocery: { type: grocerySchema },
});

const mealPlanSchema = new Schema<MealPlanDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    weekStart: { type: Date, required: true },
    seed: { type: Number, required: true },
    status: { type: String, enum: ['draft', 'approved'], required: true, default: 'draft' },
    approvedAt: { type: Date },
    warnings: { type: [String], default: [] },
    summary: summaryFields,
    days: {
      type: [daySchema],
      required: true,
      validate: {
        validator: (days: PlanDayDocument[]) => days.length === 7,
        message: 'A plan has exactly 7 days',
      },
    },
    swappedAway: { type: [swappedSchema], default: [] },
    passedOver: { type: [swappedSchema], default: undefined },
    lastChange: { type: lastChangeSchema },
    grocery: { type: grocerySchema },
    keptDay: { type: daySchema },
    builtWith: { type: new Schema<StoredBuiltWith>({ calories: Number, protein: Number, carbs: Number, fat: Number, weeklyBudgetInr: num, sealed: String }, { _id: false }) },
    groceryAtBuild: { type: new Schema({ totalInr: num, budgetInr: num }, { _id: false }) },
    replaces: { type: Schema.Types.ObjectId, ref: 'MealPlan' },
    ownDishesLeftOut: { type: [String], default: undefined },
    wantedNotes: { type: String },
  },
  // optimisticConcurrency: a save fails if the plan changed since it was read, so two swaps cannot overwrite each other.
  { timestamps: true, optimisticConcurrency: true },
);

// Plan-level rules: weekStart is UTC midnight, the 7 days follow it one by one, approved plans have approvedAt.
mealPlanSchema.pre('validate', function () {
  const plan = this as unknown as MealPlanDocument & { invalidate: (path: string, message: string) => void };
  const start = plan.weekStart instanceof Date ? plan.weekStart.getTime() : NaN;
  if (!Number.isNaN(start)) {
    if (start % DAY_MS !== 0) plan.invalidate('weekStart', 'weekStart must be UTC midnight');
    plan.days.forEach((day, index) => {
      if (day.date instanceof Date && day.date.getTime() !== start + index * DAY_MS) {
        plan.invalidate(`days.${index}.date`, 'Day dates must follow weekStart one day at a time');
      }
    });
  }
  if (plan.status === 'approved' && !plan.approvedAt) plan.invalidate('approvedAt', 'An approved plan needs approvedAt');
  if (plan.status === 'draft' && plan.approvedAt) plan.invalidate('approvedAt', 'A draft plan has no approvedAt');
});

// Newest plan of a user and week first.
mealPlanSchema.index({ userId: 1, weekStart: -1, createdAt: -1 });
mealPlanSchema.index({ userId: 1, status: 1 });
// Only one approved plan can take over from another, also when two are approved at the same moment.
mealPlanSchema.index({ replaces: 1 }, { unique: true, partialFilterExpression: { status: 'approved', replaces: { $exists: true } } });

export const MealPlanModel = model<MealPlanDocument>('MealPlan', mealPlanSchema);
