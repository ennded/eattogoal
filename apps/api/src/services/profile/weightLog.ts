import { Types } from 'mongoose';
import type { WeightEntry } from '@eat2goal/shared';
import { ProfileModel, type IProfile, type IWeighIn } from '../../models/Profile.js';
import { addDays, dayText, indiaDayStart, toIndiaClock } from '../planner/planDates.js';

/** One decimal, as a kitchen or bathroom scale shows it. */
const round = (kg: number) => Math.round(kg * 10) / 10;

/**
 * Saves today's weight in the profile and in the log, in one database step: two saves at once still give one entry for the
 * day. Never makes a profile. The targets are not calculated here.
 */
export function logWeight(userId: string, weightKg: number, now: Date): Promise<IProfile | null> {
  const start = indiaDayStart(now);
  const entry = { date: now, weightKg: round(weightKg) };
  const today = { $and: [{ $gte: ['$$entry.date', start] }, { $lt: ['$$entry.date', addDays(start, 1)] }] };
  return ProfileModel.findOneAndUpdate(
    { userId: new Types.ObjectId(userId) },
    [
      {
        $set: {
          weightKg: entry.weightKg,
          weightsHistory: {
            $concatArrays: [{ $filter: { input: { $ifNull: ['$weightsHistory', []] }, as: 'entry', cond: { $not: [today] } } }, [entry]],
          },
        },
      },
    ],
    { returnDocument: 'after', updatePipeline: true },
  );
}

/** One entry for each day in India, oldest first. Older data may have two on a day: the last one counts. */
export function toWeightEntries(history: IWeighIn[]): WeightEntry[] {
  const byDay = new Map<string, number>();
  for (const { date, weightKg } of [...history].sort((a, b) => a.date.getTime() - b.date.getTime())) {
    byDay.set(dayText(toIndiaClock(date)), weightKg);
  }
  return [...byDay].map(([date, weightKg]) => ({ date, weightKg }));
}
