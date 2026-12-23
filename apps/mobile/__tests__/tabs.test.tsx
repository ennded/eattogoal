import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import * as RootLayout from '../app/_layout';
import * as IndexRoute from '../app/index';
import * as GoalsRoute from '../app/goals';
import * as SpikeRoute from '../app/spike';
import * as AuthLayout from '../app/(auth)/_layout';
import * as LoginRoute from '../app/(auth)/login';
import * as AppLayout from '../app/(app)/_layout';
import * as HomeRoute from '../app/(app)/home';
import * as AboutYouLayout from '../app/(app)/about-you/_layout';
import * as ConsentsRoute from '../app/(app)/about-you/consents';
import * as DoctorRoute from '../app/(app)/about-you/doctor';
import * as TabsLayout from '../app/(app)/(tabs)/_layout';
import * as PlanRoute from '../app/(app)/(tabs)/plan';
import * as GroceryRoute from '../app/(app)/(tabs)/grocery';
import * as ProfileRoute from '../app/(app)/(tabs)/profile';
import { useAuthStore } from '../src/stores/authStore';
import { errorBody, jsonResponse, profileBody, testUser } from '../test-utils/helpers';

// The real layouts and the real router run here. Only the startup check, fonts and splash are replaced.
jest.mock('../src/lib/authService', () => ({
  ...jest.requireActual('../src/lib/authService'),
  bootstrapSession: jest.fn(async () => undefined),
}));
jest.mock('@expo-google-fonts/plus-jakarta-sans', () => ({ useFonts: () => [true, null] }));
jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(async () => undefined),
  hideAsync: jest.fn(async () => undefined),
}));

const routes = {
  _layout: RootLayout,
  index: IndexRoute,
  goals: GoalsRoute,
  spike: SpikeRoute,
  '(auth)/_layout': AuthLayout,
  '(auth)/login': LoginRoute,
  '(app)/_layout': AppLayout,
  '(app)/home': HomeRoute,
  '(app)/about-you/_layout': AboutYouLayout,
  '(app)/about-you/consents': ConsentsRoute,
  '(app)/about-you/doctor': DoctorRoute,
  '(app)/(tabs)/_layout': TabsLayout,
  '(app)/(tabs)/plan': PlanRoute,
  '(app)/(tabs)/grocery': GroceryRoute,
  '(app)/(tabs)/profile': ProfileRoute,
};

const originalFetch = globalThis.fetch;
function setApi(current: () => unknown) {
  globalThis.fetch = jest.fn(async (url: string) =>
    String(url).endsWith('/plans/current') ? current() : jsonResponse(200, profileBody()),
  ) as unknown as typeof fetch;
}
const noPlan = () => jsonResponse(404, errorBody('NO_PLAN', 'You have no plan yet'));

beforeEach(() => {
  // A different user each time: the root layout keeps one query cache for the whole file.
  useAuthStore.getState().setSession('access-1', { ...testUser, id: `user-${Math.random()}` });
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('tabs', () => {
  it('a signed-in user who finished About you starts on the Plan tab', async () => {
    setApi(noPlan);
    await renderRouter(routes, { initialUrl: '/' });
    expect(await screen.findByText('Build my week')).toBeTruthy();
    expect(screen).toHavePathname('/plan');
  });

  it('the last About you step opens the Plan tab', async () => {
    setApi(noPlan);
    await renderRouter(routes, { initialUrl: '/about-you/consents' });
    await fireEvent.press(await screen.findByTestId('consent-data'));
    await fireEvent.press(screen.getByText('Finish'));

    expect(await screen.findByText('Build my week')).toBeTruthy();
    await waitFor(() => expect(screen).toHavePathname('/plan'));
  });

  it('switches between Plan, Grocery and Profile', async () => {
    setApi(noPlan);
    await renderRouter(routes, { initialUrl: '/plan' });
    await screen.findByText('Build my week');

    await fireEvent.press(screen.getByTestId('tab-grocery'));
    expect(await screen.findByText('Build and approve a week plan. Your grocery list is made from it.')).toBeTruthy();
    expect(screen).toHavePathname('/grocery');

    // "Go to Plan" on the Grocery tab opens the Plan tab.
    await fireEvent.press(screen.getByTestId('grocery-go-plan'));
    await waitFor(() => expect(screen).toHavePathname('/plan'));

    await fireEvent.press(screen.getByTestId('tab-profile'));
    expect(await screen.findByText(/Signed in as/)).toBeTruthy();
    expect(screen).toHavePathname('/profile');

    await fireEvent.press(screen.getByTestId('tab-plan'));
    await waitFor(() => expect(screen).toHavePathname('/plan'));
  });

  it('an out-of-scope user on the Plan tab sees the doctor message, without tabs', async () => {
    setApi(() => jsonResponse(403, errorBody('NOT_ELIGIBLE', 'Please consult a doctor.')));
    await renderRouter(routes, { initialUrl: '/plan' });
    expect(await screen.findByText("Let's check with your doctor first")).toBeTruthy();
    expect(screen).toHavePathname('/about-you/doctor');
    expect(screen.queryByTestId('tab-plan')).toBeNull();
  });
});
