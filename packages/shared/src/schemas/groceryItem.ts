import { z } from 'zod';
import { objectIdString } from './ids.js';

export const packSizeSchema = z.object({
  label: z.string().min(1).max(60),
  grams: z.number().positive(),
});
export type PackSize = z.infer<typeof packSizeSchema>;

export const groceryItemInputSchema = z.object({
  name: z.string().min(1).max(200),
  foodIds: z.array(objectIdString).default([]),
  packSizes: z.array(packSizeSchema).min(1),
  shelfLifeDays: z.number().int().positive(),
  pricePer100g: z.number().nonnegative(),
});
export type GroceryItemInput = z.infer<typeof groceryItemInputSchema>;

export const groceryItemUpdateSchema = groceryItemInputSchema.partial();
export type GroceryItemUpdate = z.infer<typeof groceryItemUpdateSchema>;

export const groceryItemSchema = groceryItemInputSchema.extend({
  id: objectIdString,
});
export type GroceryItem = z.infer<typeof groceryItemSchema>;
