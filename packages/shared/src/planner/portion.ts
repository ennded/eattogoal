import type { PlannerRecipe } from './types.js';

export const MIN_PORTION = 0.75;
export const MAX_PORTION = 1.5;

/** Smallest step a home portion can change by, in the recipe's own measure (rotis, katori...). */
function stepFor(unit: string): number {
  const u = unit.toLowerCase();
  if (/roti|chapati|chapatti|phulka/.test(u)) return 1; // whole rotis only
  if (/piece|\bpc\b|pcs/.test(u)) return 1;
  if (/katori|glass|plate/.test(u)) return 0.5;
  return 0.5; // any other unit
}

const PLURALS: Array<[RegExp, string]> = [
  [/roti/, 'rotis'],
  [/chapati/, 'chapatis'],
  [/phulka/, 'phulkas'],
  [/piece/, 'pieces'],
  [/glass/, 'glasses'],
  [/plate/, 'plates'],
];

function unitLabel(unit: string, quantity: number): string {
  const u = unit.trim();
  if (quantity === 1 || quantity === 0.5) return u; // "1 roti", "½ katori"
  const lower = u.toLowerCase();
  for (const [pattern, plural] of PLURALS) {
    if (pattern.test(lower)) return u.replace(/\S+$/, (last) => (pattern.test(last.toLowerCase()) ? plural : last));
  }
  return u; // katori and unknown units stay as they are
}

/** 1.5 -> "1½", 0.5 -> "½", 3 -> "3". Other fractions show as a short decimal. */
export function formatQuantity(quantity: number): string {
  const whole = Math.floor(quantity + 1e-9);
  const fraction = quantity - whole;
  if (Math.abs(fraction) < 1e-9) return String(whole);
  if (Math.abs(fraction - 0.5) < 1e-9) return whole === 0 ? '½' : `${whole}½`;
  return String(Math.round(quantity * 100) / 100);
}

export interface FittedPortion {
  /** Multiplier on the recipe serving, from 0.75 to 1.5. */
  portion: number;
  /** For example "3 rotis" or "1½ katori". */
  homeMeasure: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  costInr: number;
}

/**
 * Picks the portion that gets closest to `targetKcal`, between 0.75 and 1.5 of the recipe serving,
 * in steps that make sense at home: rotis and pieces in whole numbers, katori, glass and plate in halves,
 * any other unit in halves. All numbers are computed from the recipe, never typed by hand.
 */
export function fitPortion(recipe: PlannerRecipe, targetKcal: number): FittedPortion {
  const unit = recipe.serving?.unit ?? 'serving';
  const baseQuantity = recipe.serving && recipe.serving.quantity > 0 ? recipe.serving.quantity : 1;
  const step = stepFor(unit);

  const wanted = recipe.nutrition.kcal > 0 ? targetKcal / recipe.nutrition.kcal : 1;
  const wantedPortion = Math.min(MAX_PORTION, Math.max(MIN_PORTION, wanted));

  // Every allowed amount: a multiple of the step whose portion is inside the 0.75 to 1.5 range.
  let best: { quantity: number; portion: number } | null = null;
  const first = Math.ceil((MIN_PORTION * baseQuantity - 1e-9) / step);
  const last = Math.floor((MAX_PORTION * baseQuantity + 1e-9) / step);
  for (let k = first; k <= last; k++) {
    const quantity = k * step;
    const portion = quantity / baseQuantity;
    if (best === null || Math.abs(portion - wantedPortion) < Math.abs(best.portion - wantedPortion) - 1e-9) {
      best = { quantity, portion };
    }
  }
  // No step fits inside the range (a very small serving): use the clamped portion as it is.
  const chosen = best ?? { quantity: wantedPortion * baseQuantity, portion: wantedPortion };

  const n = recipe.nutrition;
  const scale = (value: number) => Math.round(value * chosen.portion * 10) / 10;
  return {
    portion: Math.round(chosen.portion * 1000) / 1000,
    homeMeasure: `${formatQuantity(chosen.quantity)} ${unitLabel(unit, chosen.quantity)}`,
    kcal: Math.round(n.kcal * chosen.portion),
    protein: scale(n.protein),
    carbs: scale(n.carbs),
    fat: scale(n.fat),
    costInr: Math.round(recipe.costPerServing * chosen.portion * 100) / 100,
  };
}
