import AsyncStorage from '@react-native-async-storage/async-storage';
import { BackHandler } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import * as GoalsRoute from '../app/goals';
import * as AboutLayout from '../app/(app)/about-you/_layout';
import * as ActivityRoute from '../app/(app)/about-you/activity';
import * as BodyRoute from '../app/(app)/about-you/body';
import * as SizeRoute from '../app/(app)/about-you/body-size';
import * as BudgetRoute from '../app/(app)/about-you/budget';
import * as ConsentsRoute from '../app/(app)/about-you/consents';
import * as DoctorRoute from '../app/(app)/about-you/doctor';
import * as FoodRoute from '../app/(app)/about-you/food';
import * as HealthRoute from '../app/(app)/about-you/health-check';
import * as EditHealthRoute from '../app/(app)/edit/health';
import * as HomeRoute from '../app/(app)/home';
import { queryClient } from '../src/lib/queryClient';
import { QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useAuthStore } from '../src/stores/authStore';
import { useGoalStore } from '../src/stores/goalStore';
import { useProfileDraftStore } from '../src/stores/profileDraftStore';
import { jsonResponse, profileBody, testUser } from '../test-utils/helpers';

// The real screens and the real router: arrow, Android back and the answers together.
function Root() {
  return (
    <QueryClientProvider client={queryClient}>
      <Stack screenOptions={{ headerShown: false }} />
    </QueryClientProvider>
  );
}
const routes = {
  _layout: { default: Root },
  goals: GoalsRoute,
  '(app)/home': HomeRoute,
  '(app)/plan': { default: () => null },
  '(app)/profile': { default: () => null },
  '(app)/edit/health': EditHealthRoute,
  '(app)/about-you/_layout': AboutLayout,
  '(app)/about-you/body': BodyRoute,
  '(app)/about-you/body-size': SizeRoute,
  '(app)/about-you/activity': ActivityRoute,
  '(app)/about-you/food': FoodRoute,
  '(app)/about-you/budget': BudgetRoute,
  '(app)/about-you/health-check': HealthRoute,
  '(app)/about-you/doctor': DoctorRoute,
  '(app)/about-you/consents': ConsentsRoute,
};

// A tiny Android: the newest listener that answers true wins.
type Listener = Parameters<typeof BackHandler.addEventListener>[1];
let listeners: Listener[] = [];
const androidBack = () =>
  act(async () => {
    for (const listener of [...listeners].reverse()) if ((listener as () => boolean)()) return;
    throw new Error('Nothing handled Android back');
  });

const originalFetch = globalThis.fetch;
let profile: Record<string, unknown>;
let eligible: boolean;
beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  queryClient.clear();
  listeners = [];
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, listener) => {
    listeners.push(listener);
    return { remove: () => (listeners = listeners.filter((l) => l !== listener)) };
  });
  profile = profileBody();
  eligible = true;
  globalThis.fetch = jest.fn(async (url: string) =>
    jsonResponse(200, String(url).endsWith('/health-check') ? { eligible, doctorMessage: !eligible } : profile),
  ) as unknown as typeof fetch;
  useGoalStore.getState().clearGoals();
  useAuthStore.setState({ status: 'signedOut', accessToken: null, user: null });
  useAuthStore.getState().setSession('access-1', testUser);
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  jest.restoreAllMocks();
});

const press = async (id: string) => fireEvent.press(await screen.findByTestId(id));

describe('back in About you', () => {
  it('Android back keeps the answers of a step that was not finished', async () => {
    await renderRouter(routes, { initialUrl: '/about-you/body' });
    await press('sex-female');
    await press('age-row-28');
    await press('body-continue');
    await fireEvent.press(await screen.findByTestId('Weight (kg)-plus')); // height is still missing
    await androidBack();
    await waitFor(() => expect(screen).toHavePathname('/about-you/body'));
    expect(screen.getByTestId('age-wheel').props.accessibilityValue).toMatchObject({ now: 28 });
    await press('body-continue');
    expect(await screen.findByTestId('Weight (kg)-value')).toHaveTextContent('60 kg');
  });

  it('after a restart every step has a way back, with the saved answers', async () => {
    profile = profileBody({ dietType: null, foodStyle: null, region: null, healthEligible: null, aboutYouComplete: false });
    await renderRouter(routes, { initialUrl: '/home' });
    await waitFor(() => expect(screen).toHavePathname('/about-you/food'));
    await fireEvent.press(screen.getByLabelText('Back'));
    await waitFor(() => expect(screen).toHavePathname('/about-you/activity'));
    await androidBack();
    await waitFor(() => expect(screen).toHavePathname('/about-you/body-size'));
    expect(screen.getByTestId('Height (cm)-value')).toHaveTextContent('172 cm');
    await androidBack();
    await waitFor(() => expect(screen).toHavePathname('/about-you/body'));
    await androidBack();
    await waitFor(() => expect(screen).toHavePathname('/goals'));
    expect(screen.getByTestId('goal-counter')).toHaveTextContent('1 of 3 selected');
  });

  it('the doctor screen goes back to the health check, which shows the last answer', async () => {
    eligible = false;
    useProfileDraftStore.getState().setBody({ sex: 'female' });
    await renderRouter(routes, { initialUrl: '/about-you/health-check' });
    await press('health-yes');
    await waitFor(() => expect(screen).toHavePathname('/about-you/doctor'));
    await androidBack();
    await waitFor(() => expect(screen).toHavePathname('/about-you/health-check'));
    expect(screen.getByTestId('health-answer')).toHaveTextContent('Your last answer: Yes, one or more');
  });
});

describe('"Yes" by mistake in the health check of Profile', () => {
  it.each(['at once', 'after the app was closed'])('can be corrected %s, and the plan comes back', async (when) => {
    eligible = false;
    profile = profileBody({ healthEligible: false });
    if (when === 'at once') {
      await renderRouter(routes, { initialUrl: '/edit/health' });
      await screen.findByTestId('condition-eating_disorder');
      await press('health-yes');
    } else {
      await renderRouter(routes, { initialUrl: '/home' });
    }
    await waitFor(() => expect(screen).toHavePathname('/about-you/doctor'));
    await press('doctor-change');
    await waitFor(() => expect(screen).toHavePathname('/about-you/health-check'));
    eligible = true;
    profile = profileBody();
    await screen.findByTestId('condition-eating_disorder');
    await press('health-no');
    await waitFor(() => expect(screen).toHavePathname('/about-you/consents'));
    await press('consent-data');
    await press('consents-finish');
    await waitFor(() => expect(screen).toHavePathname('/plan'));
  });
});

describe('answers belong to one user', () => {
  const fill = () => {
    useProfileDraftStore.getState().setBody({ age: 41 });
    useProfileDraftStore.getState().setHealth(true);
    useProfileDraftStore.getState().setConsent(true);
    useGoalStore.getState().setPicks('lose', []);
  };
  const expectEmpty = () => {
    expect(useProfileDraftStore.getState()).toMatchObject({ body: {}, healthAnyApply: null, consentTicked: false, goals: null });
    expect(useGoalStore.getState().mainGoal).toBeNull();
  };

  it('cleared at log out', () => {
    fill();
    useAuthStore.getState().clearSession();
    expectEmpty();
  });

  it('cleared when another user logs in, kept when the same session is renewed', () => {
    fill();
    useAuthStore.getState().setSession('access-2', testUser);
    expect(useProfileDraftStore.getState().healthAnyApply).toBe(true);
    useAuthStore.getState().setSession('access-3', { ...testUser, id: 'u2' });
    expectEmpty();
  });

  it('the health answer is cleared when About you is finished, and never stored or logged', async () => {
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => jest.spyOn(console, m));
    useProfileDraftStore.getState().setBody({ sex: 'male' });
    await renderRouter(routes, { initialUrl: '/about-you/health-check' });
    await press('health-no');
    await waitFor(() => expect(screen).toHavePathname('/about-you/consents'));
    expect(useProfileDraftStore.getState().healthAnyApply).toBe(false);
    await press('consent-data');
    profile = profileBody({ healthEligible: null }); // stays in the test's routes
    await press('consents-finish');
    await waitFor(() => expect(useProfileDraftStore.getState().healthAnyApply).toBeNull());

    const stored = JSON.stringify([jest.mocked(AsyncStorage.setItem).mock.calls, jest.mocked(SecureStore.setItemAsync).mock.calls]);
    const printed = JSON.stringify(logs.flatMap((l) => l.mock.calls.map((c) => c.map(String))));
    for (const text of [stored, printed]) expect(text).not.toMatch(/anyApply|healthAnyApply/);
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  });
});
