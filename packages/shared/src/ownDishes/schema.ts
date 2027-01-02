import { z } from 'zod';
import { leaveOutIdSchema } from '../nutrition/leaveOut.js';
import { allergenSchema, dietTypeSchema, mealTypeSchema, userDietTypeSchema } from '../schemas/enums.js';
import { objectIdString } from '../schemas/ids.js';
import { nutritionPerServingSchema } from '../schemas/recipe.js';
import { HOME_UNITS, amountUnitSchema } from './homeMeasures.js';
import { masalaAnswerSchema, masalaQuestionSchema, masalaSchema } from './masala.js';

// A user's own dish: what the app sends and what the API answers. The app never sends calories, prices or allergens.

/** Most dishes one user can save. */
export const MAX_OWN_DISHES = 50;
export const MAX_OWN_DISH_NAME = 60;
export const MAX_OWN_DISH_ITEMS = 30;
export const MAX_OWN_DISH_SERVINGS = 20;
/** Most raw grams of one ingredient in the whole recipe. */
export const MAX_ITEM_GRAMS = 10_000;
/** Most cups, spoons or pieces of one ingredient. */
export const MAX_ITEM_MEASURES = 100;

/** The portions the user can choose when an own dish goes in the plan. */
export const OWN_DISH_PORTIONS = [0.5, 1, 1.5, 2] as const;
export type OwnDishPortion = (typeof OWN_DISH_PORTIONS)[number];
export const ownDishPortionSchema = z.union(OWN_DISH_PORTIONS.map((portion) => z.literal(portion)));

export const ownDishItemSchema = z
  .strictObject({ foodId: objectIdString, amount: z.number().positive(), unit: amountUnitSchema })
  .refine(({ amount, unit }) => amount <= (unit === 'g' ? MAX_ITEM_GRAMS : MAX_ITEM_MEASURES), 'This amount is too large');
export type OwnDishItem = z.infer<typeof ownDishItemSchema>;

const servingsSchema = z.number().int().min(1).max(MAX_OWN_DISH_SERVINGS);

/** POST /own-dishes/preview: the numbers while the user types. Saves nothing. */
export const previewOwnDishRequestSchema = z.strictObject({
  items: z.array(ownDishItemSchema).max(MAX_OWN_DISH_ITEMS),
  servings: servingsSchema,
  masala: masalaSchema,
});
export type PreviewOwnDishRequest = z.infer<typeof previewOwnDishRequestSchema>;

/** POST /own-dishes and PUT /own-dishes/:id. */
export const saveOwnDishRequestSchema = previewOwnDishRequestSchema.extend({
  /** Made by the app for these exact answers: "Try again" after a lost answer saves nothing twice. */
  saveKey: z.string().regex(/^[a-zA-Z0-9-]{16,64}$/),
  name: z.string().trim().min(1).max(MAX_OWN_DISH_NAME),
  mealTypes: z
    .array(mealTypeSchema)
    .min(1)
    .refine((slots) => new Set(slots).size === slots.length, 'The same meal is listed twice'),
  items: z.array(ownDishItemSchema).min(1).max(MAX_OWN_DISH_ITEMS),
});
export type SaveOwnDishRequest = z.infer<typeof saveOwnDishRequestSchema>;

const masalaCauseSchema = z.object({ question: masalaQuestionSchema, answer: masalaAnswerSchema.extract(['yes', 'unsure']) });

/** What stops this user from eating the dish, and where it comes from. */
export const dishFitSchema = z.object({
  /** The plan refuses the dish. */
  blocked: z.boolean(),
  /** Make it without these. Then it is fine for the user's allergies. */
  leaveOut: z.array(leaveOutIdSchema),
  allergies: z.array(z.object({ allergen: allergenSchema, foods: z.array(z.string()), masala: z.array(masalaCauseSchema) })),
  diet: z.object({ dietType: userDietTypeSchema, foods: z.array(z.string()), masala: z.array(masalaCauseSchema), curdWithPulse: z.boolean() }).nullable(),
  /** Foods from the "I avoid" list. */
  avoided: z.array(z.string()),
});
export type DishFit = z.infer<typeof dishFitSchema>;

/** One serving, worked out by the API. */
export const ownDishNumbersSchema = z.object({
  nutrition: nutritionPerServingSchema,
  costPerServing: z.number().nonnegative(),
  /** Foods without a price yet. The cost does not count them. */
  unpriced: z.array(z.string()),
  dietType: dietTypeSchema,
  jainSafe: z.boolean(),
  allergens: z.array(allergenSchema),
  /** From a masala the user is not sure about. */
  mayContain: z.array(allergenSchema),
  fit: dishFitSchema,
});
export type OwnDishNumbers = z.infer<typeof ownDishNumbersSchema>;

export const homeMeasureSchema = z.object({ unit: z.enum(HOME_UNITS), grams: z.number().positive() });
export const ownDishFoodSchema = z.object({ foodId: objectIdString, name: z.string(), measures: z.array(homeMeasureSchema) });
export type OwnDishFood = z.infer<typeof ownDishFoodSchema>;
const shownItemSchema = ownDishFoodSchema.extend({ amount: z.number(), unit: amountUnitSchema });
export type ShownOwnDishItem = z.infer<typeof shownItemSchema>;

/** GET /own-dishes/:id, and the answer after saving. */
export const ownDishResponseSchema = z.object({
  id: objectIdString,
  name: z.string(),
  mealTypes: z.array(mealTypeSchema),
  servings: servingsSchema,
  items: z.array(shownItemSchema),
  /** Foods that were taken off our list since. The dish cannot be saved again with them. */
  missing: z.array(z.string()),
  masala: masalaSchema,
  numbers: ownDishNumbersSchema,
});
export type OwnDishResponse = z.infer<typeof ownDishResponseSchema>;

/** GET /own-dishes/copy/:id: a recipe as the start of an own dish. Nothing is saved yet. */
export const ownDishCopySchema = ownDishResponseSchema.omit({ id: true, numbers: true }).extend({
  /** What the recipe calls optional. It is not in the copy. */
  optionalItems: z.array(z.string()),
});
export type OwnDishCopy = z.infer<typeof ownDishCopySchema>;

/** GET /own-dishes. */
export const ownDishListSchema = z.object({
  dishes: z.array(
    z.object({
      id: objectIdString,
      name: z.string(),
      mealTypes: z.array(mealTypeSchema),
      nutrition: nutritionPerServingSchema,
      costPerServing: z.number(),
      blocked: z.boolean(),
    }),
  ),
  max: z.number().int(),
});
export type OwnDishList = z.infer<typeof ownDishListSchema>;
