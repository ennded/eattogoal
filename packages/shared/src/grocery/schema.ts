import { z } from 'zod';
import { objectIdString } from '../schemas/ids.js';

/** Most foods in one pantry. */
export const MAX_PANTRY_ITEMS = 200;
/** Most grams of one food in the pantry (100 kg). */
export const MAX_PANTRY_GRAMS = 100_000;

/** What the user has at home, in raw grams. */
export const pantryItemSchema = z.strictObject({
  foodId: objectIdString,
  grams: z.number().positive().max(MAX_PANTRY_GRAMS),
});
export type PantryItem = z.infer<typeof pantryItemSchema>;

/** PUT /pantry: replaces the whole list. */
export const savePantryRequestSchema = z.strictObject({
  items: z
    .array(pantryItemSchema)
    .max(MAX_PANTRY_ITEMS)
    // The same id in upper or lower case is the same food.
    .refine((items) => new Set(items.map((i) => i.foodId.toLowerCase())).size === items.length, {
      message: 'The pantry has a food twice',
    }),
});

/** PUT /pantry/confirm: the user checked the estimate. `asOf` is the time of the estimate, so its meals are counted once. */
export const confirmPantryRequestSchema = savePantryRequestSchema.extend({ asOf: z.iso.datetime() });
