import { MAX_PANTRY_GRAMS, pantryStaplesResponseSchema, type PantryStaple, type PantryStaplesResponse } from '@eat2goal/shared';
import { apiRequest } from './api';

/** GET /pantry/staples: basic foods many homes have, with what is saved now. */
export function fetchStaples(): Promise<PantryStaplesResponse> {
  return apiRequest('/pantry/staples', pantryStaplesResponseSchema);
}

/** Food id -> raw grams at home. A food the user did not tap is not in here. */
export type StapleAmounts = Record<string, number>;

/** What is saved now. Nothing is marked that the user did not mark before. */
export const savedAmounts = (items: PantryStaple[]): StapleAmounts => Object.fromEntries(items.filter((i) => i.grams > 0).map((i) => [i.foodId, i.grams]));

/** The amounts to save: only foods that changed. 0 takes a food off the list at home. */
export function changedAmounts(items: PantryStaple[], amounts: StapleAmounts): { foodId: string; grams: number }[] {
  return items.map(({ foodId, grams }) => ({ foodId, grams: amounts[foodId] ?? 0, was: grams })).filter((i) => i.grams !== i.was).map(({ foodId, grams }) => ({ foodId, grams }));
}

const stepFrom = (grams: number) => (grams >= 2000 ? 1000 : grams >= 1000 ? 500 : 250);
export const MIN_STAPLE_GRAMS = 250;

/** One tap on +: 250 g more below 1 kg, 500 g below 2 kg, then 1 kg. */
export const moreGrams = (grams: number) => Math.min(MAX_PANTRY_GRAMS, grams + stepFrom(grams));
/** One tap on -: the same steps down, never below 250 g (tap the food to take it off). */
export const fewerGrams = (grams: number) => Math.max(MIN_STAPLE_GRAMS, grams - stepFrom(grams - 1));
