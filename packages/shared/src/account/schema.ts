import { z } from 'zod';

// Delete account: the answers of the API, and the words the app and the public web page both show.

/** What is deleted. The same list in the app and on /delete-account. */
export const DELETED_DATA = [
  'Your phone number or Google login, on every device',
  'Your profile, allergies and health check answer',
  'Your weight log and daily targets',
  'All your meal plans, dish ratings and own dishes',
  'Your grocery lists and what you have at home',
  'Your saved Swiggy login and order details in Eat2Goal',
] as const;

/** What stays, and why. */
export const KEPT_DATA = [
  'Orders in your Swiggy account. Only Swiggy can delete those.',
  'A random account number for about a day, so old logins stop working. It holds nothing about you.',
  'A scrambled form of your phone number for up to 1 hour, so nobody can send too many codes to it.',
  'Server logs and backups, until they run out. They are not used for anything else.',
] as const;

export const DELETION_IS_PERMANENT = 'This is permanent. We cannot bring your account or data back.';

export const deletionCodeSchema = z.object({ code: z.string().regex(/^\d{6}$/, 'The code has 6 digits') });
export const deletionRetrySchema = z.object({ retryToken: z.string().min(1).max(2000) });

/** GET /account/deletion: can this user delete now? */
export const deletionInfoSchema = z.object({
  /** False when it cannot be confirmed now: a Google-only account while Google login is off, or a phone account while phone login is off. */
  available: z.boolean(),
  /** How the user confirms: a code by SMS, or Google again. */
  method: z.enum(['phone', 'google']).default('phone'),
  /** Set while a Swiggy order is in progress: the user must wait. */
  waitMessage: z.string().nullable(),
  /** Something to know first, for example an old order that was never confirmed. */
  note: z.string().nullable(),
});
export type DeletionInfo = z.infer<typeof deletionInfoSchema>;

/** POST /account/deletion/google/start: Google must put this value in the token. It works once. */
export const deletionChallengeSchema = z.object({ nonce: z.string().min(1) });
export type DeletionChallenge = z.infer<typeof deletionChallengeSchema>;

/** The answer after the right code, and after "Try again". */
export const deletionResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('deleted'), note: z.string().nullable() }),
  /** The account is closed, but some data is still there. `retryToken` goes on without a new code. */
  z.object({ status: z.literal('deleting'), retryToken: z.string() }),
]);
export type DeletionResult = z.infer<typeof deletionResultSchema>;
