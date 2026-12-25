import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import InstamartConnected from '../app/(app)/instamart/connected';
import { resetInstamartLinks } from '../src/lib/instamartService';
import { useAuthStore } from '../src/stores/authStore';
import { errorBody, jsonResponse, testUser } from '../test-utils/helpers';
import { LINK_CODE } from '../test-utils/instamartBody';

const mockBack = jest.fn();
const mockReplace = jest.fn();
let mockParams: Record<string, string> = {};
let mockCanGoBack = true;
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
  useRouter: () => ({ back: mockBack, replace: mockReplace, canGoBack: () => mockCanGoBack }),
  useLocalSearchParams: () => mockParams,
}));

const originalFetch = globalThis.fetch;
function setComplete(answer: () => unknown) {
  const mock = jest.fn(async (url: string, init: RequestInit) => {
    if (`${init.method} ${url.split('/api/v1')[1]}` === 'POST /instamart/connect/complete') return answer();
    throw new Error(`Unexpected call: ${url}`);
  });
  globalThis.fetch = mock as unknown as typeof fetch;
  return mock;
}

async function renderRoute() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: 0 }, queries: { gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <InstamartConnected />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  resetInstamartLinks();
  mockCanGoBack = true;
  useAuthStore.setState({ status: 'signedIn', accessToken: 'access-1', user: testUser });
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('Swiggy login deep link', () => {
  it('links the code once and goes back to the cart flow', async () => {
    mockParams = { code: LINK_CODE };
    const mock = setComplete(() => jsonResponse(200, { connected: true, connectedAt: '2026-12-24T05:00:00.000Z' }));
    await renderRoute();
    expect(screen.getByTestId('connected-busy')).toBeTruthy();
    await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1));
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it('opens the cart flow when the app was started by the link', async () => {
    mockParams = { code: LINK_CODE };
    mockCanGoBack = false;
    setComplete(() => jsonResponse(200, { connected: true, connectedAt: '2026-12-24T05:00:00.000Z' }));
    await renderRoute();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/instamart'));
  });

  it('an old login link opened again does not ask to connect when Swiggy is already connected', async () => {
    mockParams = { code: LINK_CODE };
    globalThis.fetch = jest.fn(async (url: string) =>
      url.endsWith('/instamart/status')
        ? jsonResponse(200, { connected: true, connectedAt: '2026-12-24T05:00:00.000Z' })
        : jsonResponse(400, errorBody('LINK_EXPIRED', 'This Swiggy link has expired or was already used. Connect Swiggy again.')),
    ) as unknown as typeof fetch;
    await renderRoute();
    await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/Connect Swiggy again/)).toBeNull();
  });

  it('shows why the login did not work', async () => {
    mockParams = { error: 'expired' };
    const mock = setComplete(() => jsonResponse(500, {}));
    await renderRoute();
    expect(screen.getByText('The Swiggy login timed out')).toBeTruthy();
    expect(mock).not.toHaveBeenCalled();
  });

  it("refuses a link started from someone else's account, with the API's words", async () => {
    mockParams = { code: LINK_CODE };
    setComplete(() => jsonResponse(403, errorBody('LINK_NOT_YOURS', 'This Swiggy link was started from another account. Connect Swiggy again from your own account.')));
    await renderRoute();
    expect(await screen.findByText('This Swiggy link was started from another account. Connect Swiggy again from your own account.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('connected-back'));
    expect(mockBack).toHaveBeenCalled();
  });

  it('offline: Try again sends the same code again', async () => {
    mockParams = { code: LINK_CODE };
    let down = true;
    const mock = setComplete(() => {
      if (down) throw new TypeError('Network request failed');
      return jsonResponse(200, { connected: true, connectedAt: '2026-12-24T05:00:00.000Z' });
    });
    await renderRoute();
    await screen.findByText("Can't reach Eat2Goal");
    down = false;
    await fireEvent.press(screen.getByTestId('connected-retry'));
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(mock).toHaveBeenCalledTimes(2);
  });
});
