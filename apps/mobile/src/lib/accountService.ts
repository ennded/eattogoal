import { deletionChallengeSchema, deletionInfoSchema, deletionResultSchema, type DeletionInfo, type DeletionResult } from '@eat2goal/shared';
import { apiRequest } from './api';
import { otpSendResponseSchema, type OtpSendResponse } from './authSchemas';
import { askGoogle } from './googleSignIn';
import { queryClient } from './queryClient';
import { clearOtpRequest, clearRefreshToken } from './secureStore';
import { useAuthStore } from '../stores/authStore';

/** The server asks Swiggy about open orders, and deletes from many places. */
const DELETION_TIMEOUT_MS = 45_000;

export function fetchDeletionInfo(): Promise<DeletionInfo> {
  return apiRequest('/account/deletion', deletionInfoSchema, { timeoutMs: DELETION_TIMEOUT_MS });
}

/** Sends a code to the user's own number. The server knows the number. */
export function sendDeletionCode(): Promise<OtpSendResponse> {
  return apiRequest('/account/deletion/otp', otpSendResponseSchema, { method: 'POST', timeoutMs: DELETION_TIMEOUT_MS });
}

/** From here on the account is closed, also when the answer is "deleting". The saved login is of no use any more. */
async function closed(result: DeletionResult): Promise<DeletionResult> {
  await clearRefreshToken();
  await clearOtpRequest();
  queryClient.clear();
  return result;
}

export async function confirmDeletion(code: string): Promise<DeletionResult> {
  return closed(await apiRequest('/account/deletion/confirm', deletionResultSchema, { method: 'POST', body: { code }, timeoutMs: DELETION_TIMEOUT_MS }));
}

/** Asks the user to sign in with Google again, with a one-time value from the server. Null: the user closed the window. */
export async function askGoogleToDelete(): Promise<string | null> {
  const { nonce } = await apiRequest('/account/deletion/google/start', deletionChallengeSchema, { method: 'POST', timeoutMs: DELETION_TIMEOUT_MS });
  return askGoogle(nonce);
}

export async function confirmGoogleDeletion(idToken: string): Promise<DeletionResult> {
  return closed(await apiRequest('/account/deletion/google/confirm', deletionResultSchema, { method: 'POST', body: { idToken }, timeoutMs: DELETION_TIMEOUT_MS }));
}

/** Goes on after a failure, without a new code. */
export async function retryDeletion(retryToken: string): Promise<DeletionResult> {
  return apiRequest('/account/deletion/retry', deletionResultSchema, { method: 'POST', body: { retryToken }, auth: false, timeoutMs: DELETION_TIMEOUT_MS });
}

/** After the last screen: everything about the user leaves the phone, and the app opens at the start. */
export function leaveDeletedAccount(): void {
  useAuthStore.getState().clearSession();
}
