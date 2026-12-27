import { z, type ZodType } from 'zod';
import { API_BASE_PATH, getApiBaseUrl } from '../config';
import { apiErrorBodySchema, mobileAuthResponseSchema } from './authSchemas';
import { clearRefreshToken, getRefreshToken, saveRefreshToken } from './secureStore';
import { useAuthStore } from '../stores/authStore';

export const REQUEST_TIMEOUT_MS = 15_000;
export const MOBILE_CLIENT_HEADER = 'X-Client';

/** The server answered with an error status. `message` is the API's own message, safe to show. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** Extra facts from the API, for example retryAfterSeconds. */
  readonly details: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** The request limit was hit: the title and message for any screen. Null for every other error. */
export function waitProblem(err: unknown): { title: string; message: string } | null {
  if (!(err instanceof ApiError) || err.status !== 429) return null;
  const seconds = Number(err.details.retryAfterSeconds);
  const minutes = Math.ceil(seconds / 60);
  const when = !(seconds > 0) ? 'in a few minutes' : seconds < 60 ? 'in less than a minute' : minutes === 1 ? 'in 1 minute' : `in ${minutes} minutes`;
  return { title: 'Please wait a moment', message: `The app was used a lot in a short time. Try again ${when}.` };
}

/** The server could not be reached, or did not answer in time. */
export class NetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NetworkError';
  }
}

/** Use as the response schema for 204 No Content answers. */
export const noContent = z.null();

interface RawResponse {
  status: number;
  ok: boolean;
  data: unknown;
}

async function rawRequest(
  path: string,
  method: string,
  body: unknown,
  accessToken: string | null,
  timeoutMs: number = REQUEST_TIMEOUT_MS,
): Promise<RawResponse> {
  const url = `${getApiBaseUrl()}${API_BASE_PATH}${path}`;
  const controller = new AbortController();
  // Expo's fetch does not name its abort error "AbortError", so we track the timeout ourselves.
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetch(url, {
      method,
      headers: {
        [MOBILE_CLIENT_HEADER]: 'mobile',
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const data: unknown =
      response.status === 204 ? null : await response.json().catch(() => null);
    return { status: response.status, ok: response.ok, data };
  } catch {
    if (timedOut) {
      throw new NetworkError(
        `The server did not answer within ${timeoutMs / 1000} seconds. Please try again.`,
      );
    }
    throw new NetworkError('Cannot reach the server. Check your connection and try again.');
  } finally {
    clearTimeout(timer);
  }
}

function toApiError(res: RawResponse): ApiError {
  const parsed = apiErrorBodySchema.safeParse(res.data);
  if (parsed.success) {
    return new ApiError(res.status, parsed.data.error.code, parsed.data.error.message, parsed.data.error.details);
  }
  return new ApiError(res.status, 'UNKNOWN_ERROR', `Request failed with status ${res.status}`);
}

// ---------------------------------------------------------------------------------------------
// Token refresh.
//
// IMPORTANT: refresh calls must run ONE AT A TIME. Mobile refresh tokens are single-use: the server
// spends the token and returns a new one. If two refresh calls used the same token at once, the
// second would look like token reuse and the server would revoke every session of the user.
// So there is a single shared promise: everyone who needs a new access token waits for the same call.
// ---------------------------------------------------------------------------------------------
let refreshInFlight: Promise<string> | null = null;

export function refreshAccessToken(): Promise<string> {
  if (!refreshInFlight) {
    refreshInFlight = doRefresh().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

async function endSession(): Promise<void> {
  await clearRefreshToken();
  useAuthStore.getState().clearSession();
}

async function doRefresh(): Promise<string> {
  const refreshToken = await getRefreshToken();
  if (!refreshToken) {
    useAuthStore.getState().clearSession();
    throw new ApiError(401, 'UNAUTHORIZED', 'Your session has ended. Please log in again.');
  }

  // May throw NetworkError: then the saved session is kept, and the user stays logged in.
  const res = await rawRequest('/auth/refresh', 'POST', { refreshToken }, null);

  if (!res.ok) {
    const error = toApiError(res);
    // 400/401: the token is invalid, expired, used or revoked. The session is over.
    if (res.status === 400 || res.status === 401) {
      await endSession();
      throw new ApiError(401, 'UNAUTHORIZED', 'Your session has ended. Please log in again.');
    }
    throw error;
  }

  const parsed = mobileAuthResponseSchema.safeParse(res.data);
  if (!parsed.success) {
    throw new ApiError(res.status, 'BAD_RESPONSE', 'Unexpected answer from the server.');
  }
  // Save the NEW refresh token first: the old one is already spent on the server.
  await saveRefreshToken(parsed.data.refreshToken);
  useAuthStore.getState().setSession(parsed.data.accessToken, parsed.data.user);
  return parsed.data.accessToken;
}

// ---------------------------------------------------------------------------------------------

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** A function is evaluated again before a retry (used by logout, whose body holds the refresh token). */
  body?: unknown | (() => unknown | Promise<unknown>);
  /** Default true: attach the access token, and on a 401 refresh once and retry. */
  auth?: boolean;
  /** Default REQUEST_TIMEOUT_MS. Longer for calls that wait for Swiggy. */
  timeoutMs?: number;
}

async function resolveBody(body: RequestOptions['body']): Promise<unknown> {
  return typeof body === 'function' ? await (body as () => unknown)() : body;
}

/** Calls the API and validates the answer with `schema`. Throws ApiError or NetworkError. */
export async function apiRequest<T>(
  path: string,
  schema: ZodType<T>,
  options: RequestOptions = {},
): Promise<T> {
  const auth = options.auth ?? true;
  const method = options.method ?? 'GET';

  const tokenUsed = auth ? useAuthStore.getState().accessToken : null;
  let res = await rawRequest(path, method, await resolveBody(options.body), tokenUsed, options.timeoutMs);

  if (res.status === 401 && auth) {
    // If another request already refreshed while this one was in flight, just use the new token.
    const current = useAuthStore.getState().accessToken;
    const fresh = current && current !== tokenUsed ? current : await refreshAccessToken();
    res = await rawRequest(path, method, await resolveBody(options.body), fresh, options.timeoutMs);
  }

  if (!res.ok) throw toApiError(res);

  const parsed = schema.safeParse(res.data);
  if (!parsed.success) {
    throw new ApiError(res.status, 'BAD_RESPONSE', 'Unexpected answer from the server.');
  }
  return parsed.data;
}
