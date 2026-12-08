import { z } from 'zod';
import { objectIdString } from './ids.js';

export const appProductPlatformSchema = z.enum([
  'swiggy_instamart',
  'blinkit',
  'zepto',
  'bigbasket',
  'other',
]);
export type AppProductPlatform = z.infer<typeof appProductPlatformSchema>;

export const appProductInputSchema = z.object({
  groceryItemId: objectIdString,
  platform: appProductPlatformSchema,
  productName: z.string().min(1).max(200),
  packSize: z.string().min(1).max(60),
  price: z.number().nonnegative(),
  url: z.string().url(),
});
export type AppProductInput = z.infer<typeof appProductInputSchema>;

export const appProductUpdateSchema = appProductInputSchema.partial();
export type AppProductUpdate = z.infer<typeof appProductUpdateSchema>;

export const appProductSchema = appProductInputSchema.extend({
  id: objectIdString,
});
export type AppProduct = z.infer<typeof appProductSchema>;
