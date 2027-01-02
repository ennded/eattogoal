import { useAuthStore } from '../stores/authStore';

/** The server answered with an error. The message is written for the user. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function silentRefresh(): Promise<string> {
  const response = await fetch('/api/v1/auth/refresh', {
    method: 'POST',
    credentials: 'include',
  });
  if (!response.ok) throw new Error('Refresh failed');
  const data = (await response.json()) as { accessToken: string; user: { id: string; role: 'user' | 'admin'; phone?: string } };
  useAuthStore.getState().setAuth(data.accessToken, data.user);
  return data.accessToken;
}

export async function apiFetch(path: string, init?: RequestInit): Promise<unknown> {
  const { accessToken } = useAuthStore.getState();

  const makeRequest = (token: string | null) =>
    fetch(`/api/v1${path}`, {
      ...init,
      credentials: 'include',
      headers: {
        ...(init?.headers ?? {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

  let response = await makeRequest(accessToken);

  if (response.status === 401) {
    try {
      const newToken = await silentRefresh();
      response = await makeRequest(newToken);
    } catch {
      useAuthStore.getState().clearAuth();
      throw new Error('Session expired. Please log in again.');
    }
  }

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new ApiError(response.status, body?.error?.message ?? `Request failed with status ${response.status}`);
  }

  if (response.status === 204) return undefined;
  return response.json();
}

export async function apiGet(path: string): Promise<unknown> {
  return apiFetch(path);
}

export async function apiPost(path: string, body?: unknown): Promise<unknown> {
  return apiFetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

export async function apiPut(path: string, body?: unknown): Promise<unknown> {
  return apiFetch(path, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}
