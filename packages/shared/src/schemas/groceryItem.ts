import { z } from 'zod';
import { foodCategorySchema } from './enums.js';
import { objectIdString } from './ids.js';

/** Above these a price or a pack is a typing mistake. */
export const MAX_PACK_GRAMS = 25_000;
export const MAX_PACK_PRICE_INR = 10_000;
export const MAX_PRICE_PER_100G = 1_000;
export const MAX_PACKS = 5;

/** How a shop sells a pack: by weight, by volume or by count. */
export const packUnitSchema = z.enum(['g', 'kg', 'ml', 'l', 'piece']);
export type PackUnit = z.infer<typeof packUnitSchema>;

export const packSizeSchema = z.object({
  label: z.string().min(1).max(60),
  grams: z.number().min(1).max(MAX_PACK_GRAMS),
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
  pricePer100g: z.number().positive().max(MAX_PRICE_PER_100G),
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

/** A saved item. No limits here: an item from before the limits must still open. */
export const groceryItemSchema = groceryItemInputSchema.extend({
  id: objectIdString,
  packSizes: z.array(z.object({ label: z.string(), grams: z.number() })),
  pricePer100g: z.number(),
});
export type GroceryItem = z.infer<typeof groceryItemSchema>;

// ---- The admin "Prices" page ----

export const pricePackInputSchema = z.object({
  /** In `unit`: 500 (ml), 1.5 (kg), 12 (eggs). */
  amount: z.number().positive().max(MAX_PACK_GRAMS),
  unit: packUnitSchema,
  priceInr: z.number().min(0.01).max(MAX_PACK_PRICE_INR),
});
export type PricePackInput = z.infer<typeof pricePackInputSchema>;

/** PUT /admin/prices/:id. All packs of the item together, so one check date is right for all of them. */
export const savePriceRequestSchema = z.object({ packs: z.array(pricePackInputSchema).min(1).max(MAX_PACKS) });
export type SavePriceRequest = z.infer<typeof savePriceRequestSchema>;

/** sample: not a real price. old: real, but checked too long ago. */
export const priceStatusSchema = z.enum(['ok', 'old', 'sample']);
export type PriceStatus = z.infer<typeof priceStatusSchema>;

export const priceRowSchema = z.object({
  /** The grocery item. */
  id: objectIdString,
  itemName: z.string(),
  foodNames: z.array(z.string()),
  categories: z.array(foodCategorySchema),
  packs: z.array(z.object({ label: z.string(), grams: z.number(), amount: z.number(), unit: packUnitSchema, priceInr: z.number() })),
  pricePer100g: z.number(),
  status: priceStatusSchema,
  /** The day in India. null: never checked. */
  checkedOn: z.iso.date().nullable(),
  maxAgeDays: z.number().int(),
  units: z.array(packUnitSchema),
  /** Grams in 1 ml, for food sold by volume. */
  gramsPerMl: z.number().nullable(),
});
export type PriceRow = z.infer<typeof priceRowSchema>;

export const priceListResponseSchema = z.object({
  items: z.array(priceRowSchema),
  /** Foods that no grocery item sells, so they have no price at all. */
  foodsWithoutPrice: z.array(z.string()),
});
export type PriceListResponse = z.infer<typeof priceListResponseSchema>;
