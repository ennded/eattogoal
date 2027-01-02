import { z } from 'zod';
import { SEASONING_ALLERGENS, seasoningIdSchema, type RecipeSeasoning, type RecipeSeasonings, type SeasoningId } from '../schemas/seasonings.js';

// Masala can hide an allergen, so the user is asked about it. An answer that is missing counts as "not sure".

export const masalaAnswerSchema = z.enum(['yes', 'no', 'unsure']);
export type MasalaAnswer = z.infer<typeof masalaAnswerSchema>;

/** What is asked. "mixes" is every ready-made powder together. */
export const masalaQuestionSchema = z.enum(['hing', 'mustard_seeds', 'sesame_seeds', 'mixes']);
export type MasalaQuestion = z.infer<typeof masalaQuestionSchema>;

const SINGLE = ['hing', 'mustard_seeds', 'sesame_seeds'] as const satisfies readonly SeasoningId[];
const isSingle = (id: SeasoningId): id is (typeof SINGLE)[number] => (SINGLE as readonly SeasoningId[]).includes(id);
/** Every ready-made mix we know. A new one in SEASONING_ALLERGENS is in here by itself. */
export const MASALA_MIXES: readonly SeasoningId[] = (Object.keys(SEASONING_ALLERGENS) as SeasoningId[]).filter((id) => !isSingle(id));

export const masalaSchema = z.strictObject({
  hing: masalaAnswerSchema.optional(),
  mustard_seeds: masalaAnswerSchema.optional(),
  sesame_seeds: masalaAnswerSchema.optional(),
  mixes: masalaAnswerSchema.optional(),
  /** Which mixes, when the answer is yes. Empty: another one, or the user does not know. Then it counts as any of them. */
  mixIds: z
    .array(seasoningIdSchema)
    .refine((ids) => ids.every((id) => !isSingle(id)) && new Set(ids).size === ids.length, 'Not a list of ready-made mixes')
    .optional(),
});
export type Masala = z.infer<typeof masalaSchema>;

/** The question that is about this masala. */
export const masalaQuestionOf = (id: SeasoningId): MasalaQuestion => (isSingle(id) ? id : 'mixes');

/** The answers in the form the allergy rules read. */
export function masalaToSeasonings(masala: Masala): RecipeSeasoning[] {
  const singles = SINGLE.flatMap((id) => (masala[id] === 'no' ? [] : [{ id, sure: masala[id] === 'yes' }]));
  if (masala.mixes === 'no') return singles;
  const named = masala.mixes === 'yes' ? (masala.mixIds ?? []) : [];
  return [...singles, ...(named.length > 0 ? named.map((id) => ({ id, sure: true })) : MASALA_MIXES.map((id) => ({ id, sure: false })))];
}

/** The answers for a copy of a recipe. Never surer than the recipe: a masala it may have is "not sure" again. */
export function seasoningsToMasala(seasonings: RecipeSeasonings): Masala {
  if (seasonings === null) return {};
  const answer = (id: SeasoningId): MasalaAnswer => {
    const found = seasonings.find((s) => s.id === id);
    return !found ? 'no' : found.sure ? 'yes' : 'unsure';
  };
  const mixes = seasonings.filter((s) => !isSingle(s.id));
  return {
    hing: answer('hing'),
    mustard_seeds: answer('mustard_seeds'),
    sesame_seeds: answer('sesame_seeds'),
    ...(mixes.length === 0 ? { mixes: 'no' } : mixes.every((s) => s.sure) ? { mixes: 'yes', mixIds: mixes.map((s) => s.id) } : { mixes: 'unsure' }),
  };
}
