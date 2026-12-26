// Weekly grocery budget rules for the "Your home and budget" screen. Plain functions, so they are easy to test.

import { minWeeklyBudget } from '@eat2goal/shared';

export const MAX_BUDGET = 8000;
export const BUDGET_STEP = 100;
const DEFAULT_PER_PERSON = 1000;
const TIGHT_PER_PERSON = 700;
const COMMON_LOW_PER_PERSON = 800;
const COMMON_HIGH_PER_PERSON = 1500;

export const formatRs = (n: number) => `Rs ${n.toLocaleString('en-IN')}`;

/** "Just me" for one person, then "2 people", "3 people"... */
export const peopleLabel = (n: number) => (n === 1 ? 'Just me' : `${n} people`);

/** Lowest budget the slider allows: Rs 500 for each person. */
export const minBudget = (people: number) => Math.min(minWeeklyBudget(people), MAX_BUDGET);

/** Starting budget for a new user: Rs 1,000 for each person, never above the maximum. */
export const defaultBudget = (people: number) => Math.min(DEFAULT_PER_PERSON * people, MAX_BUDGET);

/** Keeps a budget inside the allowed range for this many people. */
export const clampBudget = (budget: number, people: number) => Math.min(MAX_BUDGET, Math.max(minBudget(people), budget));

/** A tight budget is less than Rs 700 for each person. It is only a note, it never blocks Continue. */
export const isTightBudget = (budget: number, people: number) => budget < TIGHT_PER_PERSON * people;

/** "For 1 person, Rs 800 to Rs 1,500 a week is common" (the top of the range is capped at the maximum). */
export function commonRangeText(people: number): string {
  const low = Math.min(COMMON_LOW_PER_PERSON * people, MAX_BUDGET);
  const high = Math.min(COMMON_HIGH_PER_PERSON * people, MAX_BUDGET);
  return `For ${people} ${people === 1 ? 'person' : 'people'}, ${formatRs(low)} to ${formatRs(high)} a week is common`;
}

export const TIGHT_BUDGET_NOTE = 'This is a tight budget. We will use more dal, chana, soya and eggs, and fewer paneer dishes.';
