import { ApiError } from '../../middleware/errorHandler.js';
import { GoogleUnavailableError, type GooglePayload, type GoogleVerifier } from './GoogleVerifier.js';

/** Missing verifier: no Google client ID is set, so Google login is off. */
export function googleOrRefuse(verifier: GoogleVerifier | undefined): GoogleVerifier {
  if (!verifier) throw new ApiError(503, 'GOOGLE_LOGIN_OFF', 'Google login is not available right now. Please use your phone number.');
  return verifier;
}

/**
 * Checks a Google ID token, or throws an error that is safe to show and log. Google's own errors can hold the token, so
 * they are never passed on.
 */
export async function verifyGoogleToken(verifier: GoogleVerifier | undefined, idToken: string, invalidStatus: 400 | 401): Promise<GooglePayload> {
  const google = googleOrRefuse(verifier);
  try {
    return await google.verify(idToken);
  } catch (err) {
    if (err instanceof GoogleUnavailableError) {
      throw new ApiError(503, 'GOOGLE_UNAVAILABLE', 'We could not reach Google. Please try again in a moment.');
    }
    throw new ApiError(invalidStatus, 'INVALID_GOOGLE_TOKEN', 'Google sign-in could not be verified. Please try again.');
  }
}
