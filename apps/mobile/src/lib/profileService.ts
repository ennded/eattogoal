import { z } from 'zod';
import {
  activitySchema,
  addOnCardSchema,
  bodySchema,
  mainGoalCardSchema,
  type Activity,
  type Body,
} from '@eat2goal/shared';
import { ApiError, apiRequest } from './api';
import { syncPendingGoals } from './goalsService';

// The API answers with the whole profile. These are the fields the app reads.
// Health answers are only ever kept in memory (see stores/profileDraftStore.ts), never on disk.
export const profileSchema = z.object({
  mainGoal: mainGoalCardSchema,
  addOns: z.array(addOnCardSchema),
  age: z.number().nullish(),
  sex: bodySchema.shape.sex.nullish(),
  heightCm: z.number().nullish(),
  weightKg: z.number().nullish(),
  activityLevel: activitySchema.shape.activityLevel.nullish(),
  workoutDaysPerWeek: z.number().nullish(),
  aboutYouComplete: z.boolean().nullish(),
});
export type Profile = z.infer<typeof profileSchema>;

/** PUT /profile/body: all four fields at once (the API needs them together). */
export function saveBody(body: Body): Promise<Profile> {
  return apiRequest('/profile/body', profileSchema, { method: 'PUT', body: bodySchema.parse(body) });
}

/** PUT /profile/activity. */
export function saveActivity(activity: Activity): Promise<Profile> {
  return apiRequest('/profile/activity', profileSchema, { method: 'PUT', body: activitySchema.parse(activity) });
}

/** GET /profile. Returns null when the user has no profile yet (the API answers 404). */
export async function fetchProfile(): Promise<Profile | null> {
  try {
    return await apiRequest('/profile', profileSchema);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

export type Destination = '/goals' | '/about-you/body' | '/about-you/activity' | '/home';

/** Where a signed-in user should be, decided from what the server has saved. */
export function destinationFor(profile: Profile | null): Destination {
  if (!profile) return '/goals';
  const bodyDone =
    profile.age != null && profile.sex != null && profile.heightCm != null && profile.weightKg != null;
  if (!bodyDone) return '/about-you/body';
  if (profile.activityLevel == null || profile.workoutDaysPerWeek == null) return '/about-you/activity';
  // TEMPORARY (4b-1): Food, Budget, Health check and Consents are not built yet, so a user who has saved
  // body and activity goes to Home. 4b-2 replaces this with the real rule (`aboutYouComplete`, doctor screen).
  return '/home';
}

/**
 * Used on Home: sends goals that are still waiting on the phone, then asks the server what is saved.
 * Resumes About you from the server's data, so the phone never keeps a copy of the answers.
 */
export async function resolveDestination(): Promise<Destination> {
  await syncPendingGoals();
  return destinationFor(await fetchProfile());
}
