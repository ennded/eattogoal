import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ComponentProps } from 'react';
import GoalsScreen from '../app/goals';
import HomeScreen from '../app/(app)/home';
import { toggleGoal } from '../src/lib/goalRules';
import { verifyOtp } from '../src/lib/authService';
import { useAuthStore } from '../src/stores/authStore';
import { useGoalStore } from '../src/stores/goalStore';
import { authBody, errorBody, jsonResponse, profileBody, testUser } from '../test-utils/helpers';

const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));

const originalFetch = globalThis.fetch;
function setFetch(impl: (url: string, init?: RequestInit) => Promise<unknown>): jest.Mock {
  const fn = jest.fn(impl);
  globalThis.fetch = fn as unknown as typeof fetch;
  return fn;
}
async function renderWithQuery(ui: ComponentProps<typeof QueryClientProvider>['children']) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: 0 }, queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}
async function tap(id: string) {
  await fireEvent.press(screen.getByTestId(`goal-${id}`));
}

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  useGoalStore.setState({ mainGoal: null, addOns: [] });
  useAuthStore.setState({ status: 'signedOut', accessToken: null, user: null });
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('goal rules (same as web)', () => {
  it('blocks a 4th pick', () => {
    const three = { mainGoal: 'build_muscle' as const, addOns: ['more_protein' as const, 'budget' as const] };
    const result = toggleGoal(three, 'quick_meals');
    expect(result.error).toBe('You can pick at most 3 goals');
    expect(result.picks).toEqual(three);
  });
});

describe('GoalsScreen', () => {
  it('shows the cards, the 3 locked cards, and no "Create my own goal"', async () => {
    await renderWithQuery(<GoalsScreen />);

    expect(screen.getByText('What do you want to work on?')).toBeTruthy();
    expect(screen.getByText('Pick up to 3. Your main goal is marked.')).toBeTruthy();
    for (const label of ['Lose weight', 'Gain weight', 'Build muscle', 'Eat healthy', 'More protein', 'Eat on a budget', 'Quick meals', 'Home-style food']) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    for (const label of ['Diabetes-friendly', 'Cholesterol care', 'PCOS care']) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(screen.queryByText('Create my own goal')).toBeNull();
    expect(screen.getByText('0 of 3 selected')).toBeTruthy();
  });

  it('blocks a 4th pick, keeps "3 of 3 selected" and shows a message', async () => {
    await renderWithQuery(<GoalsScreen />);

    await tap('build_muscle');
    await tap('more_protein');
    await tap('budget');
    expect(screen.getByText('3 of 3 selected')).toBeTruthy();

    await tap('quick_meals');

    expect(screen.getByText('3 of 3 selected')).toBeTruthy();
    expect(screen.getByText('You can pick at most 3 goals')).toBeTruthy();
    expect(useGoalStore.getState().addOns).toEqual(['more_protein', 'budget']);
  });

  it('marks the main goal and a new main goal replaces the old one', async () => {
    await renderWithQuery(<GoalsScreen />);

    await tap('build_muscle');
    expect(screen.getAllByText('Main')).toHaveLength(1);
    await tap('eat_healthy');

    expect(useGoalStore.getState().mainGoal).toBe('eat_healthy');
    expect(screen.getAllByText('Main')).toHaveLength(1);
    expect(screen.getByText('1 of 3 selected')).toBeTruthy();
  });

  it('shows the 02b opposite-goal state: Gain is blocked while Lose is picked', async () => {
    await renderWithQuery(<GoalsScreen />);

    await tap('lose');

    expect(screen.getByText('Not with Lose weight')).toBeTruthy();
    expect(screen.getByTestId('opposite-info')).toBeTruthy();
    expect(screen.queryByText('Diabetes-friendly')).toBeNull();

    await tap('gain'); // disabled: nothing happens
    expect(useGoalStore.getState().mainGoal).toBe('lose');
    expect(screen.getByText('1 of 3 selected')).toBeTruthy();

    await tap('lose'); // tap Lose again to change
    expect(screen.queryByTestId('opposite-info')).toBeNull();
    expect(screen.queryByText('Not with Lose weight')).toBeNull();
    expect(screen.getByText('Diabetes-friendly')).toBeTruthy();
  });

  it('Continue needs a main goal; with one it goes to login (signed out)', async () => {
    await renderWithQuery(<GoalsScreen />);

    await tap('more_protein');
    await fireEvent.press(screen.getByText('Continue'));
    expect(mockPush).not.toHaveBeenCalled();

    await tap('lose');
    await fireEvent.press(screen.getByText('Continue'));
    expect(mockPush).toHaveBeenCalledWith('/login');
  });

  it('signed in without saved goals: Continue saves with PUT /profile/goals and goes home', async () => {
    useAuthStore.getState().setSession('access-1', testUser);
    const fetchMock = setFetch(async () => jsonResponse(200, { mainGoal: 'lose', addOns: ['budget'] }));
    await renderWithQuery(<GoalsScreen />);

    await tap('lose');
    await tap('budget');
    await fireEvent.press(screen.getByText('Continue'));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/home'));
    const [url, init] = fetchMock.mock.calls[0]! as [string, RequestInit];
    expect(url).toBe('http://10.0.2.2:4000/api/v1/profile/goals');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body as string)).toEqual({ mainGoal: 'lose', addOns: ['budget'] });
    expect(useGoalStore.getState().mainGoal).toBeNull();
  });

  it('shows the API error and keeps the picks when saving fails', async () => {
    useAuthStore.getState().setSession('access-1', testUser);
    setFetch(async () => jsonResponse(500, errorBody('SERVER_ERROR', 'Something broke on our side.')));
    await renderWithQuery(<GoalsScreen />);

    await tap('lose');
    await fireEvent.press(screen.getByText('Continue'));

    expect(await screen.findByText('Something broke on our side.')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(useGoalStore.getState().mainGoal).toBe('lose');
  });
});

describe('picks persist through login', () => {
  it('are written to AsyncStorage and come back after a reload', async () => {
    await renderWithQuery(<GoalsScreen />);
    await tap('gain');
    await tap('quick_meals');

    const stored = JSON.parse((await AsyncStorage.getItem('eat2goal-goals'))!) as { state: object };
    expect(stored.state).toEqual({ mainGoal: 'gain', addOns: ['quick_meals'] });

    useGoalStore.setState({ mainGoal: null, addOns: [] }); // simulate a fresh start
    await AsyncStorage.setItem('eat2goal-goals', JSON.stringify({ state: { mainGoal: 'gain', addOns: ['quick_meals'] }, version: 0 }));
    await useGoalStore.persist.rehydrate();

    expect(useGoalStore.getState()).toMatchObject({ mainGoal: 'gain', addOns: ['quick_meals'] });
  });

  it('verifyOtp saves them with PUT /profile/goals (right body, X-Client, token) and clears them', async () => {
    useGoalStore.setState({ mainGoal: 'build_muscle', addOns: ['more_protein', 'budget'] });
    const fetchMock = setFetch(async (url) =>
      url.endsWith('/auth/otp/verify')
        ? jsonResponse(200, authBody('access-9', 'refresh-9'))
        : jsonResponse(200, { mainGoal: 'build_muscle', addOns: ['more_protein', 'budget'] }),
    );

    await verifyOtp('+919876543210', '123456');

    const [url, init] = fetchMock.mock.calls[1]! as [string, RequestInit];
    expect(url).toBe('http://10.0.2.2:4000/api/v1/profile/goals');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body as string)).toEqual({ mainGoal: 'build_muscle', addOns: ['more_protein', 'budget'] });
    expect(init.headers).toMatchObject({ 'X-Client': 'mobile', Authorization: 'Bearer access-9' });
    expect(useGoalStore.getState()).toMatchObject({ mainGoal: null, addOns: [] });
  });

  it('login still works, and the picks are kept, when the goals save fails', async () => {
    useGoalStore.setState({ mainGoal: 'lose', addOns: [] });
    setFetch(async (url) =>
      url.endsWith('/auth/otp/verify')
        ? jsonResponse(200, authBody())
        : jsonResponse(500, errorBody('SERVER_ERROR', 'down')),
    );

    await verifyOtp('+919876543210', '123456');

    expect(useAuthStore.getState().status).toBe('signedIn');
    expect(useGoalStore.getState().mainGoal).toBe('lose');
  });
});

describe('HomeScreen goal check', () => {
  beforeEach(() => {
    useAuthStore.getState().setSession('access-1', testUser);
  });

  it('skips Goals and opens the Plan tab when the server already has them', async () => {
    setFetch(async () => jsonResponse(200, profileBody()));
    await renderWithQuery(<HomeScreen />);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/plan'));
    expect(mockReplace).toHaveBeenCalledTimes(1);
  });

  it('sends the user to Goals when the server has none (404)', async () => {
    setFetch(async () => jsonResponse(404, errorBody('NOT_FOUND', 'Profile not found')));
    await renderWithQuery(<HomeScreen />);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/goals'));
  });

  it('retries a failed save: sends the waiting picks, then opens the Plan tab', async () => {
    useGoalStore.setState({ mainGoal: 'lose', addOns: ['budget'] });
    const fetchMock = setFetch(async () => jsonResponse(200, profileBody({ addOns: ['budget'] })));
    await renderWithQuery(<HomeScreen />);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/plan'));
    expect((fetchMock.mock.calls[0]![1] as RequestInit).method).toBe('PUT');
    expect(useGoalStore.getState().mainGoal).toBeNull();
  });

  it('resumes About you at Body when the server has goals but no body answers', async () => {
    setFetch(async () => jsonResponse(200, profileBody({ age: null, sex: null, heightCm: null, weightKg: null, activityLevel: null, workoutDaysPerWeek: null })));
    await renderWithQuery(<HomeScreen />);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/about-you/body'));
  });

  it('resumes About you at Activity when body is saved but activity is not', async () => {
    setFetch(async () => jsonResponse(200, profileBody({ activityLevel: null, workoutDaysPerWeek: null })));
    await renderWithQuery(<HomeScreen />);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/about-you/activity'));
  });

  it('answers that cannot be opened: a clear message with Try again, never Goals or About you, and the waiting picks stay', async () => {
    const broken = async () => jsonResponse(500, errorBody('PROFILE_UNREADABLE', "We can't open your saved answers right now. Nothing was changed. Please try again."));
    useGoalStore.setState({ mainGoal: 'lose', addOns: [] });
    setFetch(broken);
    await renderWithQuery(<HomeScreen />);
    expect(await screen.findByText("We can't open your answers")).toBeTruthy();
    expect(screen.getByText(/Nothing was changed\. Please try again\./)).toBeTruthy();
    expect(useGoalStore.getState().mainGoal).toBe('lose');
    expect(mockReplace).not.toHaveBeenCalled();

    setFetch(async () => jsonResponse(200, profileBody()));
    await fireEvent.press(screen.getByText('Try again'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/plan'));
    expect(mockReplace).toHaveBeenCalledTimes(1);
  });

  it('shows an error with Try again when the server cannot be reached, and does not leave Home', async () => {
    setFetch(async () => {
      throw new TypeError('Network request failed');
    });
    await renderWithQuery(<HomeScreen />);

    expect(await screen.findByText("Can't reach Eat2Goal")).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
