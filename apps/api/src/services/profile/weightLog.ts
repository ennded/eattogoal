import type { WeightEntry } from '@eat2goal/shared';
import type { IProfile, IWeighIn } from '../../models/Profile.js';
import { addDays, dayText, indiaDayStart, toIndiaClock } from '../planner/planDates.js';

/** One decimal, as a kitchen or bathroom scale shows it. */
const round = (kg: number) => Math.round(kg * 10) / 10;

/**
 * Puts today's weight in the profile and in the log: one entry for each day, a later one replaces it. Runs inside
 * `updateProfile`, so two at once still give one entry. The targets are not calculated here.
 */
export function addWeighIn(profile: IProfile, weightKg: number, now: Date): void {
  const start = indiaDayStart(now);
  const end = addDays(start, 1);
  const entry = { date: now, weightKg: round(weightKg) };
  profile.weightKg = entry.weightKg;
  profile.weightsHistory = [...profile.weightsHistory.filter(({ date }) => date < start || date >= end), entry];
}

/** One entry for each day in India, oldest first. Older data may have two on a day: the last one counts. */
export function toWeightEntries(history: IWeighIn[]): WeightEntry[] {
  const byDay = new Map<string, number>();
  for (const { date, weightKg } of [...history].sort((a, b) => a.date.getTime() - b.date.getTime())) {
    byDay.set(dayText(toIndiaClock(date)), weightKg);
  }
  return [...byDay].map(([date, weightKg]) => ({ date, weightKg }));
}
