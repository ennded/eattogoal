import { z } from 'zod';
import { objectIdString } from './ids.js';
import { allergenSchema, dietTypeSchema, foodCategorySchema } from './enums.js';

export const per100gSchema = z.object({
  kcal: z.number().nonnegative(),
  protein: z.number().nonnegative(),
  carbs: z.number().nonnegative(),
  fat: z.number().nonnegative(),
  fibre: z.number().nonnegative(),
});
export type Per100g = z.infer<typeof per100gSchema>;

export const foodInputSchema = z.object({
  name: z.string().min(1).max(200),
  localNames: z.array(z.string().min(1)).default([]),
  category: foodCategorySchema,
  per100g: per100gSchema,
  dietType: dietTypeSchema,
  jainSafe: z.boolean().default(false),
  allergens: z.array(allergenSchema).default([]),
  source: z.string().min(1).default('ICMR-NIN IFCT 2017'),
  verified: z.boolean().default(false),
});
export type FoodInput = z.infer<typeof foodInputSchema>;

export const foodUpdateSchema = foodInputSchema.partial();
export type FoodUpdate = z.infer<typeof foodUpdateSchema>;

export const foodSchema = foodInputSchema.extend({
  id: objectIdString,
});
export type Food = z.infer<typeof foodSchema>;
