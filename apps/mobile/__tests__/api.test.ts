import { z } from 'zod';
import { apiRequest } from '../src/lib/api';
import { bootstrapSession, logout } from '../src/lib/authService';
import { getRefreshToken, saveRefreshToken } from '../src/lib/secureStore';
import { useAuthStore } from '../src/stores/authStore';
import { authBody, errorBody, jsonResponse, testUser } from '../test-utils/helpers';

const originalFetch = globalThis.fetch;
const okSchema = z.object({ ok: z.boolean() });

function setFetch(impl: (url: string, init?: RequestInit) => Promise<unknown>): jest.Mock {
  const fn = jest.fn(impl);
  globalThis.fetch = fn as unknown as typeof fetch;
  return fn;
}

beforeEach(() => {
  useAuthStore.setState({ status: 'signedOut', accessToken: null, user: null });
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('apiRequest', () => {
  it('always sends X-Client: mobile and the access token', async () => {
    useAuthStore.getState().setSession('access-1', testUser);
    const fetchMock = setFetch(async () => jsonResponse(200, { ok: true }));

    await apiRequest('/ping', okSchema);

    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(init.headers).toMatchObject({ 'X-Client': 'mobile', Authorization: 'Bearer access-1' });
  });

  it('two simultaneous 401s trigger exactly ONE refresh, then both retry', async () => {
    useAuthStore.getState().setSession('old-access', testUser);
    await saveRefreshToken('refresh-old');

    let refreshCalls = 0;
    const fetchMock = setFetch(async (url, init) => {
      if (url.endsWith('/auth/refresh')) {
        refreshCalls += 1;
        await new Promise((r) => setTimeout(r, 20)); // slow refresh, so both 401s overlap
        return jsonResponse(200, authBody('new-access', 'refresh-new'));
      }
      const auth = (init?.headers as Record<string, string>).Authorization;
      return auth === 'Bearer new-access'
        ? jsonResponse(200, { ok: true })
        : jsonResponse(401, errorBody('UNAUTHORIZED', 'expired'));
    });

    const [a, b] = await Promise.all([apiRequest('/a', okSchema), apiRequest('/b', okSchema)]);

    expect(a).toEqual({ ok: true });
    expect(b).toEqual({ ok: true });
    expect(refreshCalls).toBe(1);
    // The new refresh token is saved, the old one is gone.
    expect(await getRefreshToken()).toBe('refresh-new');
    expect(fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/auth/refresh'))).toHaveLength(1);
  });

  it('a network failure during refresh does NOT log the user out', async () => {
    useAuthStore.getState().setSession('old-access', testUser);
    await saveRefreshToken('refresh-old');
    setFetch(async (url) => {
      if (url.endsWith('/auth/refresh')) throw new TypeError('Network request failed');
      return jsonResponse(401, errorBody('UNAUTHORIZED', 'expired'));
    });

    await expect(apiRequest('/a', okSchema)).rejects.toThrow(/Cannot reach the server/);

    expect(await getRefreshToken()).toBe('refresh-old');
    expect(useAuthStore.getState().status).toBe('signedIn');
  });

  it('a real 401 from the refresh endpoint ends the session', async () => {
    useAuthStore.getState().setSession('old-access', testUser);
    await saveRefreshToken('refresh-old');
    setFetch(async (url) =>
      url.endsWith('/auth/refresh')
        ? jsonResponse(401, errorBody('UNAUTHORIZED', 'reused'))
        : jsonResponse(401, errorBody('UNAUTHORIZED', 'expired')),
    );

    await expect(apiRequest('/a', okSchema)).rejects.toThrow(/log in again/);

    expect(await getRefreshToken()).toBeNull();
    expect(useAuthStore.getState().status).toBe('signedOut');
  });
});

describe('logout', () => {
  it('sends the refresh token in the body, then clears SecureStore and the session', async () => {
    useAuthStore.getState().setSession('access-1', testUser);
    await saveRefreshToken('refresh-1');
    const fetchMock = setFetch(async () => jsonResponse(204, null));

    await logout();

    const [url, init] = fetchMock.mock.calls[0]! as [string, RequestInit];
    expect(url).toMatch(/\/auth\/logout$/);
    expect(JSON.parse(init.body as string)).toEqual({ refreshToken: 'refresh-1' });
    expect(await getRefreshToken()).toBeNull();
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedOut', accessToken: null, user: null });
  });

  it('still logs out on this phone when the server cannot be reached', async () => {
    useAuthStore.getState().setSession('access-1', testUser);
    await saveRefreshToken('refresh-1');
    setFetch(async () => {
      throw new TypeError('Network request failed');
    });

    await logout();

    expect(await getRefreshToken()).toBeNull();
    expect(useAuthStore.getState().status).toBe('signedOut');
  });

  it('sends the NEW refresh token when the access token had expired (lazy body)', async () => {
    useAuthStore.getState().setSession('old-access', testUser);
    await saveRefreshToken('refresh-old');
    const bodies: unknown[] = [];
    setFetch(async (url, init) => {
      if (url.endsWith('/auth/refresh')) return jsonResponse(200, authBody('new-access', 'refresh-new'));
      bodies.push(JSON.parse(init?.body as string));
      const auth = (init?.headers as Record<string, string>).Authorization;
      return auth === 'Bearer new-access' ? jsonResponse(204, null) : jsonResponse(401, errorBody('UNAUTHORIZED', 'x'));
    });

    await logout();

    expect(bodies).toEqual([{ refreshToken: 'refresh-old' }, { refreshToken: 'refresh-new' }]);
  });
});

describe('bootstrapSession', () => {
  it('goes to signedOut when there is no saved refresh token', async () => {
    await bootstrapSession();
    expect(useAuthStore.getState().status).toBe('signedOut');
  });

  it('signs in silently when the saved refresh token is valid', async () => {
    await saveRefreshToken('refresh-1');
    setFetch(async () => jsonResponse(200, authBody('access-2', 'refresh-2')));

    await bootstrapSession();

    expect(useAuthStore.getState()).toMatchObject({ status: 'signedIn', accessToken: 'access-2' });
    expect(await getRefreshToken()).toBe('refresh-2');
  });

  it('too many requests at app start does not log the user out', async () => {
    await saveRefreshToken('refresh-1');
    setFetch(async () => jsonResponse(429, errorBody('RATE_LIMITED', 'Please wait a moment, then try again.')));
    await bootstrapSession();
    expect(useAuthStore.getState().status).toBe('bootstrapError');
    expect(await getRefreshToken()).toBe('refresh-1');
  });

  it('keeps the saved session and shows a retry state when the server is unreachable', async () => {
    await saveRefreshToken('refresh-1');
    setFetch(async () => {
      throw new TypeError('Network request failed');
    });

    await bootstrapSession();

    expect(useAuthStore.getState().status).toBe('bootstrapError');
    expect(await getRefreshToken()).toBe('refresh-1');
  });
});
