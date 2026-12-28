import { z } from 'zod';
import type { Allergen } from './enums.js';

/**
 * Masala and tempering that can hide an allergen. They are too small to list as ingredients, so each recipe records
 * them here. Add a new one with its allergens and every recipe that uses it is covered.
 */
export const SEASONING_ALLERGENS = {
  mustard_seeds: ['mustard'],
  /** Asafoetida. The powder sold in shops is usually mixed with wheat flour. */
  hing: ['gluten'],
  sesame_seeds: ['sesame'],
  /** Ready-made powder: usually has hing, often mustard. */
  sambar_powder: ['gluten', 'mustard'],
  /** Ready-made powder: usually has hing. */
  chaat_masala: ['gluten'],
  /** Maharashtrian masala: has sesame, usually hing, sometimes mustard. */
  goda_masala: ['gluten', 'mustard', 'sesame'],
  /** Bengali five spices: one of them is mustard. */
  panch_phoron: ['mustard'],
  /** Ready-made powder: usually has hing, sometimes mustard. */
  bisi_bele_bath_powder: ['gluten', 'mustard'],
  /** Indore masala for poha: usually has hing. */
  jeeravan_masala: ['gluten'],
  /** Ver: usually made with mustard oil. */
  kashmiri_masala: ['mustard'],
} as const satisfies Record<string, readonly Allergen[]>;

/** Masala that usually has onion or garlic in it, so the dish is never Jain-safe. Kashmiri ver has garlic and shallots. */
export const SEASONINGS_WITH_ONION_OR_GARLIC: readonly string[] = ['kashmiri_masala'] satisfies (keyof typeof SEASONING_ALLERGENS)[];

export const seasoningIdSchema = z.enum(
  Object.keys(SEASONING_ALLERGENS) as [keyof typeof SEASONING_ALLERGENS, ...Array<keyof typeof SEASONING_ALLERGENS>],
);
export type SeasoningId = z.infer<typeof seasoningIdSchema>;

export const recipeSeasoningSchema = z.object({
  id: seasoningIdSchema,
  /** false: this dish may have it. It still counts as an allergen, and it is on the list to check. */
  sure: z.boolean(),
});
export type RecipeSeasoning = z.infer<typeof recipeSeasoningSchema>;

/** null: nobody has recorded the masala yet, so the recipe counts as having every allergen that masala can hide. */
export const recipeSeasoningsSchema = z
  .array(recipeSeasoningSchema)
  .refine((list) => new Set(list.map((s) => s.id)).size === list.length, 'The same masala is listed twice')
  .nullable();
export type RecipeSeasonings = z.infer<typeof recipeSeasoningsSchema>;
