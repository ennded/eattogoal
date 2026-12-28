import { MAX_PANTRY_GRAMS, pantryStaplesResponseSchema, type PantryEstimateResponse, type PantryStaple, type PantryStaplesResponse } from '@eat2goal/shared';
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

/** One food on the "Is this still right?" screen. */
export interface CheckRow {
  foodId: string;
  label: string;
  /** What one tap marks: the estimate, or one shop pack of a food we did not expect. */
  tapGrams: number;
  /** The amount comes from the grocery list, so it is a guess. */
  guess: boolean;
}

/** The estimate in three parts: what should be at home, fresh food that may still be good, and the usual foods it does not have. */
export function checkRows(estimate: PantryEstimateResponse, staples: PantryStaple[]): Record<'home' | 'fridge' | 'others', CheckRow[]> {
  const known = new Set([...estimate.items, ...estimate.fridge].map((i) => i.foodId));
  return {
    home: estimate.items.map((i) => ({ foodId: i.foodId, label: staples.find((s) => s.foodId === i.foodId)?.label ?? i.name, tapGrams: i.grams, guess: i.bought })),
    fridge: estimate.fridge.map((i) => ({ foodId: i.foodId, label: i.name, tapGrams: i.grams, guess: true })),
    others: staples.filter((s) => !known.has(s.foodId)).map((s) => ({ foodId: s.foodId, label: s.label, tapGrams: s.packGrams, guess: false })),
  };
}

const stepFrom = (grams: number) => (grams >= 2000 ? 1000 : grams >= 1000 ? 500 : 250);
export const MIN_STAPLE_GRAMS = 250;

/** One tap on +: 250 g more below 1 kg, 500 g below 2 kg, then 1 kg. */
export const moreGrams = (grams: number) => Math.min(MAX_PANTRY_GRAMS, grams + stepFrom(grams));
/** One tap on -: the same steps down, never below 250 g (tap the food to take it off). */
export const fewerGrams = (grams: number) => Math.max(MIN_STAPLE_GRAMS, grams - stepFrom(grams - 1));
