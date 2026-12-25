import * as SecureStore from 'expo-secure-store';

// The refresh token lives ONLY here (Android Keystore / iOS Keychain). Never AsyncStorage.
const REFRESH_TOKEN_KEY = 'eat2goal.refreshToken';

export async function getRefreshToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
  } catch {
    // An unreadable keystore entry is treated as "no session".
    return null;
  }
}

export async function saveRefreshToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, token);
}

export async function clearRefreshToken(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
  } catch {
    // Nothing more we can do; the in-memory session is cleared by the caller anyway.
  }
}

// The last OTP request: ONLY the phone number and when a new code may be asked for. Never the code itself.
// It keeps the countdown right when the app is closed and opened again, and is removed after login.
const OTP_REQUEST_KEY = 'eat2goal.otpRequest';
/** A code lives for 5 minutes, and a new one may be asked for after 1: after that the number is of no use. */
const OTP_REQUEST_KEEP_MS = 4 * 60_000;

export interface OtpRequest {
  /** E.164, for example +919876543210. */
  phone: string;
  /** Time in ms (Date.now()). */
  resendAt: number;
}

export async function saveOtpRequest({ phone, resendAt }: OtpRequest): Promise<void> {
  try {
    await SecureStore.setItemAsync(OTP_REQUEST_KEY, JSON.stringify({ phone, resendAt }));
  } catch {
    // Without it the server still enforces the 60 seconds.
  }
}

export async function getOtpRequest(): Promise<OtpRequest | null> {
  try {
    const saved = JSON.parse((await SecureStore.getItemAsync(OTP_REQUEST_KEY)) ?? 'null') as Partial<OtpRequest> | null;
    if (typeof saved?.phone !== 'string' || typeof saved.resendAt !== 'number') return null;
    if (Date.now() > saved.resendAt + OTP_REQUEST_KEEP_MS) {
      await clearOtpRequest();
      return null;
    }
    return { phone: saved.phone, resendAt: saved.resendAt };
  } catch {
    return null;
  }
}

export async function clearOtpRequest(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(OTP_REQUEST_KEY);
  } catch {
    // It holds no secret, and is ignored a few minutes later anyway.
  }
}
