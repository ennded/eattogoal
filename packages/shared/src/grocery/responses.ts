import { z } from 'zod';
import { objectIdString } from '../schemas/ids.js';
import type { GroceryLine } from './groceryList.js';
import type { PriceCheck } from './priceCheck.js';

// What the API answers. The API builds these objects, the apps read them with the same schemas.

export const packCountSchema = z.object({
  label: z.string(),
  grams: z.number(),
  count: z.number().int(),
});

/** One food of the grocery list. All grams are raw grams. */
export const groceryLineSchema = z.object({
  foodId: objectIdString,
  name: z.string(),
  neededGrams: z.number(),
  pantryGrams: z.number(),
  /** What is still missing, before rounding to packs. */
  toBuyGrams: z.number(),
  /** null: no shop item sells this food yet. */
  itemName: z.string().nullable(),
  packs: z.array(packCountSchema),
  packGrams: z.number(),
  leftoverGrams: z.number(),
  /** Price of the full packs. null: no price is known. */
  costInr: z.number().nullable(),
  shelfLifeDays: z.number().nullable(),
  /** The price is a sample, not a real one. */
  isEstimate: z.boolean(),
  priceCheckedOn: z.iso.date().optional(),
  isOldPrice: z.boolean().optional(),
}) satisfies z.ZodType<GroceryLine>;
export type GroceryLineResponse = z.infer<typeof groceryLineSchema>;

export const priceCheckSchema = z.object({
  lowInr: z.number(),
  highInr: z.number(),
  oldestOn: z.iso.date().nullable(),
  pricedCount: z.number().int(),
  sampleCount: z.number().int(),
  oldCount: z.number().int(),
}) satisfies z.ZodType<PriceCheck>;

/** GET /plans/:id/grocery-list. */
export const groceryListResponseSchema = z.object({
  planId: objectIdString,
  weekStart: z.iso.date(),
  householdSize: z.number().int().positive(),
  /** The list also has the food for the rest of this day, from the plan before this one. */
  restOfDay: z.iso.date().optional(),
  items: z.array(groceryLineSchema),
  /** Full packs: what the user pays. Foods without a price are not in here, see `unpricedCount`. */
  totalCostInr: z.number(),
  usedCostInr: z.number(),
  hasEstimates: z.boolean(),
  /** Foods to buy that have no price, so the total is too low by these. */
  unpricedCount: z.number().int().nonnegative(),
  /** The likely range and how good the prices are. Missing: the API is older than this. */
  prices: priceCheckSchema.optional(),
  /** The user checked the food at home during this plan, so the list has only the meals after that. */
  mealsLeftOnly: z.boolean().optional(),
});
export type GroceryListResponse = z.infer<typeof groceryListResponseSchema>;

/** GET /plans/:id/grocery-preview: what the grocery list of a draft would cost if it was approved now. Saves nothing. */
export const groceryPreviewResponseSchema = groceryListResponseSchema
  .pick({ planId: true, householdSize: true, restOfDay: true, totalCostInr: true, hasEstimates: true, unpricedCount: true, prices: true })
  .extend({
    /** The first day the list buys food for. */
    firstDay: z.iso.date(),
    /** The user's weekly budget, to compare the total with. */
    budgetInr: z.number().optional(),
  });
export type GroceryPreviewResponse = z.infer<typeof groceryPreviewResponseSchema>;

/** GET /pantry and PUT /pantry. Foods that were deleted are left out by the API. */
export const pantryResponseSchema = z.object({
  items: z.array(z.object({ foodId: objectIdString, name: z.string(), grams: z.number() })),
});
export type PantryResponse = z.infer<typeof pantryResponseSchema>;

/** GET /pantry/staples: basic foods many homes have, one row for each food. */
export const pantryStaplesResponseSchema = z.object({
  items: z.array(
    z.object({
      foodId: objectIdString,
      /** Short name, such as "Toor dal". */
      label: z.string(),
      /** One shop pack: what one tap saves. */
      packGrams: z.number().positive(),
      /** Saved at home now. 0: the user did not say they have it. */
      grams: z.number().nonnegative(),
    }),
  ),
});
export type PantryStaplesResponse = z.infer<typeof pantryStaplesResponseSchema>;
export type PantryStaple = PantryStaplesResponse['items'][number];

/** GET /pantry/estimate: what should be left at home now. Nothing is saved until the user confirms it. */
export const pantryEstimateResponseSchema = z.object({
  /** The time of the estimate. Goes back with PUT /pantry/confirm. */
  asOf: z.iso.datetime(),
  /** Meals were eaten since the food at home was last checked: ask "Is this still right?". */
  due: z.boolean(),
  /** `due`, and it was not checked today either: a new grocery list may be wrong. */
  unchecked: z.boolean(),
  /** `bought`: part of the amount comes from the grocery list. We do not know what the user really bought. */
  items: z.array(z.object({ foodId: objectIdString, name: z.string(), grams: z.number().positive(), bought: z.boolean() })),
  /** Fresh food of this week that should still be good. Only in the middle of a plan, and it counts only when the user says so. */
  fridge: z.array(z.object({ foodId: objectIdString, name: z.string(), grams: z.number().positive() })),
  /** Names of food that is left out because it spoils. */
  notCounted: z.array(z.string()),
});
export type PantryEstimateResponse = z.infer<typeof pantryEstimateResponseSchema>;
