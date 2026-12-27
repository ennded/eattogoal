import crypto from 'node:crypto';

export const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000; // 1 minute between sends
/** Codes for one phone number, login and delete account together. */
export const OTP_MAX_SENDS = 8;
export const OTP_SENDS_WINDOW_MS = 60 * 60 * 1000; // 1 hour

export function generateOtp(): string {
  return String(crypto.randomInt(100_000, 1_000_000));
}

export function hashOtp(otp: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(otp).digest('hex');
}
