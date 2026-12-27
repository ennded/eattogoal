import { waitFor } from '@testing-library/react-native';
import * as WebBrowser from 'expo-web-browser';
import { NetworkError, ApiError } from '../src/lib/api';
import {
  completeConnect,
  connectWithBrowser,
  amountText,
  describeInstamartError,
  fetchInstamartStatus,
  formatInr,
  itemsToAdd,
  previewTotal,
  readReturnParams,
  resetInstamartLinks,
} from '../src/lib/instamartService';
import { queryClient } from '../src/lib/queryClient';
import { useAuthStore } from '../src/stores/authStore';
import { useInstamartStore } from '../src/stores/instamartStore';
import { errorBody, jsonResponse, testUser } from '../test-utils/helpers';
import { LINK_CODE, PANEER, fillBody, previewBody } from '../test-utils/instamartBody';

const originalFetch = globalThis.fetch;
function setFetch(handler: (call: string, body: unknown) => unknown) {
  const mock = jest.fn(async (url: string, init: RequestInit) =>
    handler(`${init.method} ${url.split('/api/v1')[1]}`, init.body ? JSON.parse(String(init.body)) : undefined),
  );
  globalThis.fetch = mock as unknown as typeof fetch;
  return mock;
}

beforeEach(() => {
  jest.clearAllMocks();
  resetInstamartLinks();
  useAuthStore.setState({ status: 'signedIn', accessToken: 'access-1', user: testUser });
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('instamartService', () => {
  it('status is null when the feature is off on the server', async () => {
    setFetch(() => jsonResponse(404, errorBody('FEATURE_DISABLED', 'Instamart is not available yet.')));
    await expect(fetchInstamartStatus()).resolves.toBeNull();
  });

  it('links a one-time code once, even when the browser and the deep link both send it', async () => {
    let release: () => void = () => undefined;
    const mock = setFetch(() => new Promise((resolve) => (release = () => resolve(jsonResponse(200, { connected: true, connectedAt: '2026-12-24T05:00:00.000Z' })))));
    const a = completeConnect(LINK_CODE);
    const b = completeConnect(LINK_CODE);
    await waitFor(() => expect(mock).toHaveBeenCalled());
    release();
    await Promise.all([a, b]);
    expect(mock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(mock.mock.calls[0]![1].body))).toEqual({ code: LINK_CODE });
  });

  it('a failed link may be tried again', async () => {
    let fail = true;
    const mock = setFetch(() => {
      if (fail) throw new TypeError('Network request failed');
      return jsonResponse(200, { connected: true, connectedAt: '2026-12-24T05:00:00.000Z' });
    });
    await expect(completeConnect(LINK_CODE)).rejects.toBeInstanceOf(NetworkError);
    fail = false;
    await completeConnect(LINK_CODE);
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it('connectWithBrowser: cancelled, refused and connected', async () => {
    const calls: string[] = [];
    setFetch((call) => {
      calls.push(call);
      if (call === 'POST /instamart/connect') return jsonResponse(200, { authorizeUrl: 'https://mock.swiggy.test/auth/authorize' });
      return jsonResponse(200, { connected: true, connectedAt: '2026-12-24T05:00:00.000Z' });
    });
    const open = jest.mocked(WebBrowser.openAuthSessionAsync);
    open.mockResolvedValueOnce({ type: WebBrowser.WebBrowserResultType.DISMISS });
    await expect(connectWithBrowser()).resolves.toBe('cancelled');
    open.mockResolvedValueOnce({ type: 'success', url: 'eat2goal://instamart/connected?error=expired' });
    await expect(connectWithBrowser()).resolves.toEqual({ error: 'expired' });
    open.mockResolvedValueOnce({ type: 'success', url: `eat2goal://instamart/connected?code=${LINK_CODE}` });
    await expect(connectWithBrowser()).resolves.toBe('connected');
    expect(calls.filter((c) => c === 'POST /instamart/connect/complete')).toHaveLength(1);
  });

  it('reads the deep link: a code of the right length, a known error, or missing', () => {
    expect(readReturnParams({ code: LINK_CODE })).toEqual({ code: LINK_CODE });
    expect(readReturnParams({ code: [LINK_CODE] })).toEqual({ code: LINK_CODE });
    expect(readReturnParams({ code: 'short' })).toEqual({ error: 'missing' });
    expect(readReturnParams({ error: 'denied' })).toEqual({ error: 'denied' });
    expect(readReturnParams({ error: '<script>' })).toEqual({ error: 'missing' });
  });

  it('adds ticked "please check" items to the API total and the count', () => {
    const preview = previewBody() as Parameters<typeof previewTotal>[0];
    expect(previewTotal(preview, new Set())).toBe(120);
    expect(itemsToAdd(preview, new Set())).toBe(1);
    expect(previewTotal(preview, new Set([PANEER]))).toBe(301);
    expect(itemsToAdd(preview, new Set([PANEER]))).toBe(2);
  });

  it('says if it is enough, what is extra and what is short', () => {
    const line = (choice: object) =>
      ({ ...previewBody().lines[0], toBuyGrams: 120, choice: { spinId: 's', skuId: 'k', count: 1, ...choice } }) as Parameters<typeof amountText>[0];
    expect(amountText(line({ totalGrams: 240, extraGrams: 120, approxWeight: true, useWithinDays: 4 }))).toEqual({
      text: 'Enough: about 240 g. You need 120 g',
      tip: 'About 120 g extra. Use it within 4 days',
      tone: 'good',
    });
    expect(amountText(line({ totalGrams: 1000, extraGrams: 880 }))).toEqual({ text: 'Enough: 1 kg. You need 120 g', tip: '880 g extra for later', tone: 'good' });
    expect(amountText(line({ totalGrams: 120 })).tip).toBeNull();
    expect(amountText(line({ totalGrams: 110, shortGrams: 10, approxWeight: true }))).toEqual({ text: 'About 10 g short. You need 120 g', tip: null, tone: 'short' });
    expect(amountText(line({}))).toEqual({ text: 'You need 120 g', tip: null, tone: 'unknown' });
  });

  it('formats rupees with paise only when there are any', () => {
    expect(formatInr(1234)).toBe('Rs 1,234');
    expect(formatInr(64.5)).toBe('Rs 64.5');
    expect(formatInr(-20)).toBe('-Rs 20');
  });

  it('names each failure', () => {
    expect(describeInstamartError(new NetworkError('x')).kind).toBe('offline');
    expect(describeInstamartError(new ApiError(409, 'INSTAMART_RECONNECT', 'x')).kind).toBe('reconnect');
    expect(describeInstamartError(new ApiError(503, 'INSTAMART_UNAVAILABLE', 'x')).kind).toBe('down');
    expect(describeInstamartError(new ApiError(410, 'PREVIEW_EXPIRED', 'x')).kind).toBe('expired');
    expect(describeInstamartError(new ApiError(409, 'PREVIEW_OUTDATED', 'x'))).toMatchObject({ kind: 'expired', title: 'Your meals changed' });
    expect(describeInstamartError(new ApiError(409, 'CART_NOT_EMPTY', 'x')).kind).toBe('cartNotEmpty');
    expect(describeInstamartError(new ApiError(429, 'RATE_LIMITED', 'x', { retryAfterSeconds: 200 }))).toMatchObject({ title: 'Please wait a moment', message: expect.stringContaining('in 4 minutes') });
    expect(describeInstamartError(new ApiError(429, 'UNKNOWN_ERROR', 'x')).title).toBe('Too many tries');
    expect(describeInstamartError(new ApiError(500, 'INTERNAL', 'stack trace')).message).not.toContain('stack');
  });

  it('logout clears the cart fill in progress and the Swiggy status cache', async () => {
    useInstamartStore.getState().setAddress('addr-home');
    useInstamartStore.getState().setPreview(previewBody() as Parameters<typeof previewTotal>[0]);
    useInstamartStore.getState().toggle(PANEER);
    useInstamartStore.getState().setResult(fillBody() as never);
    queryClient.setQueryData(['instamart', testUser.id], { connected: true, connectedAt: null });

    useAuthStore.getState().clearSession();

    expect(useInstamartStore.getState()).toMatchObject({ addressId: null, preview: null, ticked: [], result: null });
    expect(queryClient.getQueryData(['instamart', testUser.id])).toBeUndefined();
  });
});
