import { z } from 'zod';

/** GET /config, public. What is turned on, the same for everyone. Never a key, an ID or anything about a user. */
export const publicConfigSchema = z.object({
  /** The ways to log in, and to confirm a deleted account. */
  login: z.object({ phone: z.boolean(), google: z.boolean() }),
});
export type PublicConfig = z.infer<typeof publicConfigSchema>;
