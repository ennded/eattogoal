import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { CONSENT_TEXT } from '@eat2goal/shared';
import ConsentsScreen from '../app/(app)/about-you/consents';
import ProfileScreen from '../app/(app)/(tabs)/profile';
import LoginScreen from '../app/(auth)/login';
import { useAuthStore } from '../src/stores/authStore';
import { useProfileDraftStore } from '../src/stores/profileDraftStore';
import { errorBody, jsonResponse, profileBody, testUser } from '../test-utils/helpers';

// Terms and Privacy policy open on the public web address. A fake API and a mock address only.

jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() }),
}));

const originalFetch = globalThis.fetch;
let client: QueryClient;
let openUrl: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  process.env.EXPO_PUBLIC_WEB_URL = 'https://mock.example/';
  openUrl = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  useProfileDraftStore.getState().reset();
  globalThis.fetch = jest.fn(async (url: string) => {
    const path = url.split('/api/v1')[1];
    if (path === '/config') return jsonResponse(200, { login: { phone: true, google: false } });
    if (path === '/profile') return jsonResponse(200, profileBody());
    return jsonResponse(404, errorBody('FEATURE_DISABLED', 'Off'));
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  delete process.env.EXPO_PUBLIC_WEB_URL;
  client.clear();
  jest.restoreAllMocks();
});

async function open(Screen: () => React.JSX.Element, signedIn: boolean) {
  useAuthStore.setState(signedIn ? { status: 'signedIn', accessToken: 'access-1', user: testUser } : { status: 'signedOut', accessToken: null, user: null });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { gcTime: 0 } } });
  await render(
    <QueryClientProvider client={client}>
      <Screen />
    </QueryClientProvider>,
  );
}
const press = async (id: string) => fireEvent.press(await screen.findByTestId(id));

describe.each([
  ['Login', LoginScreen, false],
  ['Profile', ProfileScreen, true],
])('%s', (_name, Screen, signedIn) => {
  it('opens both pages at the right address', async () => {
    await open(Screen, signedIn);
    await press('open-terms');
    await press('open-privacy');
    expect(openUrl.mock.calls).toEqual([['https://mock.example/terms'], ['https://mock.example/privacy']]);
    expect(screen.queryByTestId('legal-error')).toBeNull();
  });
});

describe('Consents', () => {
  it('has the agreed words, a box that is not ticked, and the link', async () => {
    await open(ConsentsScreen, true);
    expect(screen.getByText(CONSENT_TEXT)).toBeTruthy();
    expect(screen.getByTestId('consent-data').props.accessibilityState).toEqual({ checked: false });
    expect(screen.queryByText(/encrypted|securely/)).toBeNull();
    await press('open-privacy');
    expect(openUrl).toHaveBeenCalledWith('https://mock.example/privacy');
  });
});

describe('When a page cannot be opened', () => {
  it.each([undefined, '', 'mock.example'])('address %p: says so and opens nothing', async (address) => {
    if (address === undefined) delete process.env.EXPO_PUBLIC_WEB_URL;
    else process.env.EXPO_PUBLIC_WEB_URL = address;
    await open(LoginScreen, false);
    await press('open-terms');
    expect(await screen.findByTestId('legal-error')).toHaveTextContent(/eat2goal@gmail\.com/);
    expect(openUrl).not.toHaveBeenCalled();
  });

  it('no browser: says so, and the message goes away when it works', async () => {
    openUrl.mockRejectedValueOnce(new Error('no app'));
    await open(ProfileScreen, true);
    await press('open-privacy');
    expect(await screen.findByTestId('legal-error')).toBeTruthy();
    await press('open-privacy');
    await waitFor(() => expect(screen.queryByTestId('legal-error')).toBeNull());
  });
});
