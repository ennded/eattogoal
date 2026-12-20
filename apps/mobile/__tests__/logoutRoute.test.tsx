import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import * as RootLayout from '../app/_layout';
import * as GoalsRoute from '../app/goals';
import * as IndexRoute from '../app/index';
import * as AppLayout from '../app/(app)/_layout';
import * as HomeRoute from '../app/(app)/home';
import * as AuthLayout from '../app/(auth)/_layout';
import * as LoginRoute from '../app/(auth)/login';
import * as SpikeRoute from '../app/spike';
import { saveRefreshToken, getRefreshToken } from '../src/lib/secureStore';
import { useAuthStore } from '../src/stores/authStore';
import { useGoalStore } from '../src/stores/goalStore';
import { jsonResponse, testUser } from '../test-utils/helpers';

// The real layout and the real auth gate (Stack.Protected) run here. Only the startup network
// check, the fonts and the native splash are replaced.
jest.mock('../src/lib/authService', () => ({
  ...jest.requireActual('../src/lib/authService'),
  bootstrapSession: jest.fn(async () => undefined),
}));
jest.mock('@expo-google-fonts/plus-jakarta-sans', () => ({
  useFonts: () => [true, null],
  PlusJakartaSans_400Regular: 1,
  PlusJakartaSans_500Medium: 1,
  PlusJakartaSans_600SemiBold: 1,
  PlusJakartaSans_700Bold: 1,
  PlusJakartaSans_800ExtraBold: 1,
}));
jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(async () => undefined),
  hideAsync: jest.fn(async () => undefined),
}));

const originalFetch = globalThis.fetch;

const routes = {
  _layout: RootLayout,
  index: IndexRoute,
  goals: GoalsRoute,
  spike: SpikeRoute,
  '(auth)/_layout': AuthLayout,
  '(auth)/login': LoginRoute,
  '(app)/_layout': AppLayout,
  '(app)/home': HomeRoute,
};

beforeEach(async () => {
  await AsyncStorage.clear();
  useGoalStore.setState({ mainGoal: null, addOns: [] });
  useAuthStore.setState({ status: 'loading', accessToken: null, user: null });
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('logout route', () => {
  it('Home -> Log out lands on the Goals screen (no blank screen)', async () => {
    useAuthStore.getState().setSession('access-1', testUser);
    await saveRefreshToken('refresh-1');
    globalThis.fetch = jest.fn(async (url: string) =>
      String(url).endsWith('/profile')
        ? jsonResponse(200, { mainGoal: 'lose', addOns: [] })
        : jsonResponse(204, null),
    ) as unknown as typeof fetch;

    await renderRouter(routes, { initialUrl: '/home' });
    expect(await screen.findByText("You're logged in")).toBeTruthy();

    await fireEvent.press(screen.getByText('Log out'));

    expect(await screen.findByText('What do you want to work on?')).toBeTruthy();
    await waitFor(() => expect(screen).toHavePathname('/goals'));
    expect(useAuthStore.getState().status).toBe('signedOut');
    expect(await getRefreshToken()).toBeNull();
  });

  it('also lands on Goals when the session ends by itself (for example an expired refresh token)', async () => {
    useAuthStore.getState().setSession('access-1', testUser);
    globalThis.fetch = jest.fn(async () => jsonResponse(200, { mainGoal: 'lose', addOns: [] })) as unknown as typeof fetch;

    await renderRouter(routes, { initialUrl: '/home' });
    expect(await screen.findByText("You're logged in")).toBeTruthy();

    await act(async () => {
      useAuthStore.getState().clearSession(); // what api.ts does when the server rejects the refresh token
    });

    expect(await screen.findByText('What do you want to work on?')).toBeTruthy();
    await waitFor(() => expect(screen).toHavePathname('/goals'));
  });
});
