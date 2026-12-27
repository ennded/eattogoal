import { z } from 'zod';

export const userRoleSchema = z.enum(['user', 'admin']);
export type UserRole = z.infer<typeof userRoleSchema>;

export const userSchema = z.object({
  id: z.string(),
  phone: z.string().optional(),
  googleId: z.string().optional(),
  role: userRoleSchema,
  createdAt: z.string(),
});
export type User = z.infer<typeof userSchema>;

const indianPhone = z.string().regex(/^\+91[6-9]\d{9}$/, 'Invalid Indian mobile number (+91XXXXXXXXXX)');

export const otpSendRequestSchema = z.object({ phone: indianPhone });
export type OtpSendRequest = z.infer<typeof otpSendRequestSchema>;

export const otpVerifyRequestSchema = z.object({
  phone: indianPhone,
  code: z.string().length(6).regex(/^\d{6}$/, 'OTP must be 6 digits'),
});
export type OtpVerifyRequest = z.infer<typeof otpVerifyRequestSchema>;

export const googleAuthRequestSchema = z.object({ idToken: z.string().min(1).max(10_000) });
export type GoogleAuthRequest = z.infer<typeof googleAuthRequestSchema>;

export const authResponseSchema = z.object({
  accessToken: z.string(),
  user: userSchema,
});
export type AuthResponse = z.infer<typeof authResponseSchema>;
