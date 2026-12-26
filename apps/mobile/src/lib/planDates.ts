import type { PlanDayResponse } from '@eat2goal/shared';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const INDIA_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** Monday first, like `weekday` in the plan. */
export const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const WEEKDAY_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** Today in India as YYYY-MM-DD, the same day the API uses. */
export function indiaToday(now: number = Date.now()): string {
  return new Date(now + INDIA_OFFSET_MS).toISOString().slice(0, 10);
}

export function dayOfMonth(date: string): number {
  return Number(date.slice(8, 10));
}

function monthName(date: string): string {
  return MONTHS[Number(date.slice(5, 7)) - 1] ?? '';
}

/** "7 Dec" */
export const dateLabel = (date: string) => `${dayOfMonth(date)} ${monthName(date)}`;

/** "7 to 13 Dec", or "28 Dec to 3 Jan" when the week crosses a month. */
export function weekLabel(days: PlanDayResponse[]): string {
  const first = days[0]?.date;
  const last = days[days.length - 1]?.date;
  if (!first || !last) return '';
  const start = monthName(first) === monthName(last) ? `${dayOfMonth(first)}` : `${dayOfMonth(first)} ${monthName(first)}`;
  return `${start} to ${dayOfMonth(last)} ${monthName(last)}`;
}
