import { googleAuthRequestSchema, otpSendRequestSchema, otpVerifyRequestSchema } from '@eat2goal/shared';
import { ApiError, NetworkError, apiRequest, noContent, refreshAccessToken } from './api';
import {
  mobileAuthResponseSchema,
  otpSendResponseSchema,
  type MobileAuthResponse,
  type OtpSendResponse,
} from './authSchemas';
import { syncPendingGoals } from './goalsService';
import { askGoogle } from './googleSignIn';
import { clearOtpRequest, clearRefreshToken, getRefreshToken, saveOtpRequest, saveRefreshToken } from './secureStore';
import { useAuthStore } from '../stores/authStore';

/** The API allows a new code only after 60 seconds. It also says so in its answers. */
export const RESEND_SECONDS = 60;

/**
 * How long the server says to wait, when it refused to send because a code was sent a moment ago. Else null.
 * RATE_LIMITED is the limit for all requests: no code was sent then, so the code screen must not open.
 */
export function retryAfterSeconds(err: unknown): number | null {
  const seconds = err instanceof ApiError && err.status === 429 && err.code !== 'RATE_LIMITED' ? err.details.retryAfterSeconds : null;
  return typeof seconds === 'number' && seconds > 0 ? seconds : null;
}

/**
 * POST /auth/otp/send. `phone` is E.164, for example +919876543210. The time of the next allowed code is saved, so the
 * countdown is right on every screen and after a restart.
 */
export async function sendOtp(phone: string): Promise<OtpSendResponse> {
  const body = otpSendRequestSchema.safeParse({ phone });
  if (!body.success) throw new Error('Enter a valid Indian mobile number.');
  const waitFrom = (seconds: number) => saveOtpRequest({ phone, resendAt: Date.now() + seconds * 1000 });
  try {
    const sent = await apiRequest('/auth/otp/send', otpSendResponseSchema, {
      method: 'POST',
      body: body.data,
      auth: false,
    });
    await waitFrom(sent.resendInSeconds ?? RESEND_SECONDS);
    return sent;
  } catch (err) {
    const wait = retryAfterSeconds(err);
    if (wait !== null) await waitFrom(wait);
    throw err;
  }
}

/** After every login: saves the session on the phone. */
async function startSession(result: MobileAuthResponse): Promise<void> {
  await saveRefreshToken(result.refreshToken);
  await clearOtpRequest();
  useAuthStore.getState().setSession(result.accessToken, result.user);
  // Goals picked before login are saved now. If this fails the picks stay on the phone and Home tries again.
  await syncPendingGoals().catch(() => undefined);
}

/** Login with Google. False: the user closed the Google window, and nothing happened. */
export async function loginWithGoogle(): Promise<boolean> {
  const idToken = await askGoogle();
  if (!idToken) return false;
  await startSession(
    await apiRequest('/auth/google', mobileAuthResponseSchema, { method: 'POST', body: googleAuthRequestSchema.parse({ idToken }), auth: false }),
  );
  return true;
}

/** POST /auth/otp/verify. On success the session is saved (refresh token in SecureStore). */
export async function verifyOtp(phone: string, code: string): Promise<void> {
  const body = otpVerifyRequestSchema.safeParse({ phone, code });
  if (!body.success) throw new Error('Enter the 6-digit code.');
  const result = await apiRequest('/auth/otp/verify', mobileAuthResponseSchema, {
    method: 'POST',
    body: body.data,
    auth: false,
  });
  await startSession(result);
}

/** Runs once at app start: if a refresh token exists, refresh silently. */
export async function bootstrapSession(): Promise<void> {
  const { setStatus, clearSession } = useAuthStore.getState();
  const token = await getRefreshToken();
  if (!token) {
    clearSession();
    return;
  }
  try {
    await refreshAccessToken();
  } catch (err) {
    if (useAuthStore.getState().status === 'signedIn') return;
    const serverDown = err instanceof NetworkError || (err instanceof ApiError && (err.status >= 500 || err.status === 429));
    // Server unreachable or too many requests: keep the saved session and let the user retry. Anything else: signed out.
    if (serverDown) setStatus('bootstrapError');
    else clearSession();
  }
}

/** Revokes this device's session on the server, then clears everything on the phone. */
export async function logout(): Promise<void> {
  try {
    await apiRequest('/auth/logout', noContent, {
      method: 'POST',
      // Read at send time, so a refresh that happens first (expired access token) cannot leave us
      // with an already-spent token in the body.
      body: async () => ({ refreshToken: (await getRefreshToken()) ?? '' }),
    });
  } catch {
    // Offline or already expired: the user still gets logged out on this phone.
  } finally {
    await clearRefreshToken();
    useAuthStore.getState().clearSession();
  }
}
