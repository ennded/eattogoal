import type { MealType } from '@eat2goal/shared';

const DAY_MS = 24 * 60 * 60 * 1000;
/** India time is UTC+5:30, with no summer time. */
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** The same moment, moved so that its UTC date is the date in India. The planner reads UTC dates. */
export function toIndiaClock(moment: Date): Date {
  return new Date(moment.getTime() + IST_OFFSET_MS);
}

/** UTC midnight of today's date in India. */
export function indiaToday(now: Date): Date {
  return parseDay(dayText(toIndiaClock(now)));
}

/** The moment the day starts in India. */
export function indiaDayStart(now: Date): Date {
  return new Date(indiaToday(now).getTime() - IST_OFFSET_MS);
}

/** The hour in India when each meal of the day is over. */
const MEAL_OVER_HOUR: Record<MealType, number> = { breakfast: 11, lunch: 16, snack: 19, dinner: 24 };

/** Is this meal of today still to come (or being eaten now)? */
export function mealIsAhead(slot: MealType, now: Date): boolean {
  return toIndiaClock(now).getUTCHours() < MEAL_OVER_HOUR[slot];
}

/** Is this meal over? `date` is UTC midnight of its day. */
export function mealIsOver(date: Date, slot: MealType, now: Date): boolean {
  const today = indiaToday(now);
  return date < today || (date.getTime() === today.getTime() && !mealIsAhead(slot, now));
}

/** YYYY-MM-DD of a date stored as UTC midnight. */
export function dayText(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function parseDay(text: string): Date {
  return new Date(`${text}T00:00:00Z`);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

export function daysBetween(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / DAY_MS);
}
