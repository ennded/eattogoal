import { z } from 'zod';
import { HEALTH_TIMEOUT_MS, getGoogleClientId } from '../config';
import { NetworkError, apiRequest } from './api';

// The only file that knows the Google package. Never log what it returns: the ID token is a login.

/** No client ID in .env: the app hides everything about Google. */
export function isGoogleEnabled(): boolean {
  return getGoogleClientId() !== null;
}

const NO_ACCOUNT = 'There is no Google account on this phone. Add one in the phone settings, or use your phone number.';
const PLAY_SERVICES = 'Google Play services on this phone are missing or too old. Please update them, or use your phone number.';
const NOT_SET_UP = 'Google login does not work in this version of the app. Please use your phone number.';
const FAILED = 'Google sign-in did not work. Please try again, or use your phone number.';
const OFFLINE = 'No internet connection. Please check it and try again.';

/** Google gives no clear error when the phone is offline, so we look for ourselves. */
async function messageOr(message: string): Promise<string> {
  try {
    await apiRequest('/health', z.unknown(), { auth: false, timeoutMs: HEALTH_TIMEOUT_MS });
  } catch (err) {
    if (err instanceof NetworkError) return OFFLINE;
  }
  return message;
}

/**
 * Opens Google's account window. Returns the ID token, or null when the user closed the window. Any other problem throws an
 * error with a message to show. `nonce`: the value from our server that Google must put in the token.
 */
export async function askGoogle(nonce?: string): Promise<string | null> {
  const webClientId = getGoogleClientId();
  if (!webClientId) throw new Error(NOT_SET_UP);
  let response;
  try {
    // Loaded only now: an app build without the native part must still open the login screen.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { GoogleOneTapSignIn } = require('react-native-nitro-google-signin') as typeof import('react-native-nitro-google-signin');
    GoogleOneTapSignIn.configure({ webClientId, nonce: nonce ?? null });
    await GoogleOneTapSignIn.checkPlayServices();
    response = await GoogleOneTapSignIn.presentExplicitSignIn();
    // The package keeps the token on the phone. We have our own login, so it must not stay there.
    if (response.type === 'success') await GoogleOneTapSignIn.signOut().catch(() => undefined);
  } catch (err) {
    const code = (err as { code?: unknown } | null)?.code;
    if (code === 'SIGN_IN_CANCELLED') return null;
    if (code === 'PLAY_SERVICES_NOT_AVAILABLE') throw new Error(PLAY_SERVICES);
    if (code === 'DEVELOPER_ERROR') throw new Error(NOT_SET_UP);
    throw new Error(await messageOr(FAILED));
  }
  if (response.type === 'cancelled') return null;
  if (response.type === 'noSavedCredentialFound') throw new Error(await messageOr(NO_ACCOUNT));
  if (!response.data?.idToken) throw new Error(FAILED);
  return response.data.idToken;
}
