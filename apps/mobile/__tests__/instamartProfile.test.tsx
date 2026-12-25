import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import ProfileScreen from '../app/(app)/(tabs)/profile';
import { useAuthStore } from '../src/stores/authStore';
import { useInstamartStore } from '../src/stores/instamartStore';
import { errorBody, jsonResponse, testUser } from '../test-utils/helpers';

jest.mock('expo-router', () => ({ useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]), useRouter: () => ({ push: jest.fn() }) }));

const originalFetch = globalThis.fetch;
function setApi(status: () => unknown, disconnect: () => unknown = () => ({ ok: true, status: 204, json: async () => null })) {
  const calls: string[] = [];
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit) => {
    const call = `${init.method} ${url.split('/api/v1')[1]}`;
    calls.push(call);
    if (call === 'GET /instamart/status') return status();
    if (call === 'DELETE /instamart/connection') return disconnect();
    throw new Error(`Unexpected call: ${call}`);
  }) as unknown as typeof fetch;
  return calls;
}

async function renderProfile() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: 0 }, queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <ProfileScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  useAuthStore.setState({ status: 'signedIn', accessToken: 'access-1', user: testUser });
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('Profile: Swiggy', () => {
  it('is hidden when the feature is off', async () => {
    const calls = setApi(() => jsonResponse(404, errorBody('FEATURE_DISABLED', 'Instamart is not available yet.')));
    await renderProfile();
    await waitFor(() => expect(calls).toContain('GET /instamart/status'));
    expect(screen.queryByTestId('swiggy-row')).toBeNull();
  });

  it('Disconnect asks first, then ends the connection and clears the cart fill', async () => {
    let connected = true;
    const calls = setApi(() => jsonResponse(200, { connected, connectedAt: connected ? '2026-12-20T05:00:00.000Z' : null }), () => {
      connected = false;
      return { ok: true, status: 204, json: async () => null };
    });
    useInstamartStore.getState().setAddress('addr-home');
    await renderProfile();
    await fireEvent.press(await screen.findByTestId('swiggy-disconnect'));

    // Keep connected: nothing is sent.
    await fireEvent.press(within(screen.getByTestId('disconnect-sheet')).getByTestId('disconnect-cancel'));
    expect(calls).not.toContain('DELETE /instamart/connection');

    await fireEvent.press(screen.getByTestId('swiggy-disconnect'));
    await fireEvent.press(screen.getByTestId('disconnect-confirm'));
    await waitFor(() => expect(screen.getByTestId('swiggy-state')).toHaveTextContent(/Not connected/));
    expect(calls.filter((c) => c === 'DELETE /instamart/connection')).toHaveLength(1);
    expect(screen.queryByTestId('disconnect-sheet')).toBeNull();
    expect(useInstamartStore.getState().addressId).toBeNull();
  });

  it('a failed disconnect says why and keeps the sheet open', async () => {
    setApi(
      () => jsonResponse(200, { connected: true, connectedAt: '2026-12-20T05:00:00.000Z' }),
      () => {
        throw new TypeError('Network request failed');
      },
    );
    await renderProfile();
    await fireEvent.press(await screen.findByTestId('swiggy-disconnect'));
    await fireEvent.press(screen.getByTestId('disconnect-confirm'));
    expect(await screen.findByText('Cannot reach the server. Check your connection and try again.')).toBeTruthy();
    expect(screen.getByTestId('disconnect-sheet')).toBeTruthy();
  });
});
