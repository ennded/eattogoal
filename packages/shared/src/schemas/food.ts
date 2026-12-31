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
  /** What users see: the local name with English in brackets, such as "Palak (Spinach)". Missing: `name` is shown. */
  displayName: z.string().trim().min(1).max(200).optional(),
  localNames: z.array(z.string().min(1)).default([]),
  category: foodCategorySchema,
  /** Always for 100 g of RAW food (dry rice, dry dal, uncooked meat). */
  per100g: per100gSchema,
  /** Cooked grams from 1 g raw: 2.8 for rice, below 1 for food that shrinks. Missing: no cooked weight is known. */
  yieldFactor: z.number().positive().max(10).optional(),
  /** Grams in 1 ml (1.03 for milk). Only for food sold by volume. Missing: no ml/gram conversion is known. */
  densityGPerMl: z.number().min(0.3).max(3).optional(),
  /** About how much one piece weighs as sold, with peel. An estimate, for shops that sell by the piece. */
  gramsPerPiece: z.number().positive().max(5000).optional(),
  /** About how much one bunch weighs as sold. An estimate, for shops that sell by the bunch. */
  gramsPerBunch: z.number().positive().max(5000).optional(),
  /** The part of the bought weight that is eaten: 0.72 for an orange without peel. Missing: all of it (1). */
  ediblePart: z.number().positive().max(1).optional(),
  dietType: dietTypeSchema,
  jainSafe: z.boolean().default(false),
  allergens: z.array(allergenSchema).default([]),
  /** Oats sold with a gluten-free certificate. Missing or false: oats count as gluten. No effect on other foods. */
  certifiedGlutenFree: z.boolean().optional(),
  source: z.string().min(1).default('ICMR-NIN IFCT 2017'),
  verified: z.boolean().default(false),
});
export type FoodInput = z.infer<typeof foodInputSchema>;

/** No defaults here: a field that is not sent must stay as it is (a default would clear the allergens on every edit). */
export const foodUpdateSchema = foodInputSchema
  .extend({
    localNames: foodInputSchema.shape.localNames.unwrap(),
    jainSafe: foodInputSchema.shape.jainSafe.unwrap(),
    allergens: foodInputSchema.shape.allergens.unwrap(),
    source: foodInputSchema.shape.source.unwrap(),
    verified: foodInputSchema.shape.verified.unwrap(),
  })
  .partial();
export type FoodUpdate = z.infer<typeof foodUpdateSchema>;

/** The name users see. Certified oats say so, because the ordinary ones are not safe for a gluten allergy. */
export function shownFoodName(food: { name: string; displayName?: string; certifiedGlutenFree?: boolean }): string {
  const name = food.displayName ?? food.name;
  return food.certifiedGlutenFree && /\boats?\b/i.test(food.name) && !/gluten/i.test(name) ? `${name}, certified gluten-free` : name;
}

export const foodSchema = foodInputSchema.extend({
  id: objectIdString,
});
export type Food = z.infer<typeof foodSchema>;
