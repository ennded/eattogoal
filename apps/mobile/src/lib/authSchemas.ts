import { z } from 'zod';
import { authResponseSchema, userSchema } from '@eat2goal/shared';

// The shared schemas describe requests and the web response. The mobile responses add a few fields
// (the API only sends them when the request has `X-Client: mobile`), so we extend, not copy.

/** Login / refresh response for mobile: the shared one, plus the refresh token in the body. */
export const mobileAuthResponseSchema = authResponseSchema.extend({
  refreshToken: z.string().min(1),
});
export type MobileAuthResponse = z.infer<typeof mobileAuthResponseSchema>;

/** POST /auth/otp/send. `devOtp` only exists in local development (see the API's SmsProvider). */
export const otpSendResponseSchema = z.object({
  message: z.string(),
  /** Seconds until the server allows a new code. */
  resendInSeconds: z.number().positive().optional(),
  devOtp: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
});
export type OtpSendResponse = z.infer<typeof otpSendResponseSchema>;

/** Error body used by every API error. */
export const apiErrorBodySchema = z.object({
  error: z.object({ code: z.string(), message: z.string(), details: z.record(z.string(), z.unknown()).optional() }),
});

export { userSchema };
export type { User } from '@eat2goal/shared';
