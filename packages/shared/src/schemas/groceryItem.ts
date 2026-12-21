import { z } from 'zod';
import { objectIdString } from './ids.js';

export const packSizeSchema = z.object({
  label: z.string().min(1).max(60),
  grams: z.number().positive(),
});
export type PackSize = z.infer<typeof packSizeSchema>;

/** Where a price came from. 'mock' is an estimate for development: find and replace these before launch. */
export const priceSourceSchema = z.enum(['mock', 'manual']);
export type PriceSource = z.infer<typeof priceSourceSchema>;

export const groceryItemInputSchema = z.object({
  name: z.string().min(1).max(200),
  foodIds: z.array(objectIdString).default([]),
  packSizes: z.array(packSizeSchema).min(1),
  shelfLifeDays: z.number().int().positive(),
  pricePer100g: z.number().nonnegative(),
  priceSource: priceSourceSchema.default('manual'),
});
export type GroceryItemInput = z.infer<typeof groceryItemInputSchema>;

/** No defaults here: a field that is not sent must stay as it is (a default would unlink the foods on every price change). */
export const groceryItemUpdateSchema = groceryItemInputSchema
  .extend({
    foodIds: groceryItemInputSchema.shape.foodIds.unwrap(),
    priceSource: groceryItemInputSchema.shape.priceSource.unwrap(),
  })
  .partial();
export type GroceryItemUpdate = z.infer<typeof groceryItemUpdateSchema>;

export const groceryItemSchema = groceryItemInputSchema.extend({
  id: objectIdString,
});
export type GroceryItem = z.infer<typeof groceryItemSchema>;
