// Expo inlines EXPO_PUBLIC_* variables at build time, so they must be read as
// `process.env.EXPO_PUBLIC_NAME` (not through a variable).
export const API_BASE_PATH = '/api/v1';
export const HEALTH_TIMEOUT_MS = 8000;

/** The WEB client ID, not the Android one. Null: not set, so Google login is hidden. */
export function getGoogleClientId(): string | null {
  return process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim() || null;
}

export function getApiBaseUrl(): string {
  const url = process.env.EXPO_PUBLIC_API_URL;
  if (!url) {
    throw new Error(
      'EXPO_PUBLIC_API_URL is not set. Copy apps/mobile/.env.example to apps/mobile/.env and restart Expo.',
    );
  }
  return url.replace(/\/+$/, '');
}
