import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import type { ComponentProps } from 'react';
import BudgetScreen from '../app/(app)/about-you/budget';
import ConsentsScreen from '../app/(app)/about-you/consents';
import DoctorScreen from '../app/(app)/about-you/doctor';
import FoodScreen from '../app/(app)/about-you/food';
import HealthCheckScreen from '../app/(app)/about-you/health-check';
import HomeScreen from '../app/(app)/home';
import { logout } from '../src/lib/authService';
import { destinationFor, type Profile } from '../src/lib/profileService';
import { useAuthStore } from '../src/stores/authStore';
import { useProfileDraftStore } from '../src/stores/profileDraftStore';
import { errorBody, jsonResponse, profileBody, testUser } from '../test-utils/helpers';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockDismissTo = jest.fn();
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
  useRouter: () => ({ push: mockPush, replace: mockReplace, dismissTo: mockDismissTo }),
  useLocalSearchParams: () => ({}),
}));
jest.mock('../src/lib/authService', () => ({
  ...jest.requireActual('../src/lib/authService'),
  logout: jest.fn(async () => undefined),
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
function sent(fetchMock: jest.Mock, call = 0) {
  const [url, init] = fetchMock.mock.calls[call]! as [string, RequestInit];
  return { url, method: init.method, body: JSON.parse(init.body as string) as unknown };
}

beforeEach(() => {
  jest.clearAllMocks();
  useProfileDraftStore.getState().reset();
  useAuthStore.setState({ status: 'signedIn', accessToken: 'access-1', user: testUser });
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('Food habits (mockup 10)', () => {
  it('shows the tiles, the choices and hides the items that need new logic', async () => {
    await renderWithQuery(<FoodScreen />);

    expect(screen.getByText('What do you eat?')).toBeTruthy();
    expect(screen.getByText('Step 3 of 3')).toBeTruthy();
    for (const label of ['Veg', 'Veg + egg', 'Non-veg', 'Jain', 'Vegan', 'Home-style', 'Mixed', 'Modern', 'Milk', 'Mustard']) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(screen.queryByText('I like')).toBeNull();
    expect(screen.queryByText('I avoid')).toBeNull();
    expect(screen.queryByText('Your numbers')).toBeNull();
  });

  it('asks for diet, food style and cooking style when empty, and sends nothing', async () => {
    const fetchMock = setFetch(async () => jsonResponse(200, profileBody()));
    await renderWithQuery(<FoodScreen />);

    await fireEvent.press(screen.getByText('Continue'));

    expect(await screen.findByText('Choose what you eat')).toBeTruthy();
    expect(screen.getByText('Pick your food style')).toBeTruthy();
    expect(screen.getByText('Pick your cooking style')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('saves with PUT /profile/food-habits and goes to Budget', async () => {
    const fetchMock = setFetch(async () => jsonResponse(200, profileBody()));
    await renderWithQuery(<FoodScreen />);

    await fireEvent.press(screen.getByTestId('diet-egg'));
    await fireEvent.press(screen.getByTestId('region-maharashtrian'));
    await fireEvent.press(screen.getByTestId('style-home'));
    await fireEvent.press(screen.getByTestId('allergen-peanut'));
    await fireEvent.press(screen.getByTestId('allergen-soy'));
    await fireEvent.press(screen.getByTestId('allergen-soy')); // tap again: removed
    await fireEvent.press(screen.getByText('Continue'));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/about-you/budget'));
    expect(sent(fetchMock)).toEqual({
      url: 'http://10.0.2.2:4000/api/v1/profile/food-habits',
      method: 'PUT',
      body: { dietType: 'egg', allergens: ['peanut'], dislikes: [], foodStyle: 'home', region: 'maharashtrian' },
    });
  });

  it('offers North, South, Maharashtra, West and East & North-East', async () => {
    await renderWithQuery(<FoodScreen />);
    expect(screen.getAllByTestId(/^region-/).map((c) => c.props.testID)).toEqual(['region-north_indian', 'region-south_indian', 'region-maharashtrian', 'region-west_indian', 'region-east_indian']);
    expect(screen.getByText('West')).toBeTruthy();
    expect(screen.getByText('East & North-East')).toBeTruthy();
  });

  it('shows the API message and stays here when saving fails', async () => {
    setFetch(async () => jsonResponse(500, errorBody('SERVER_ERROR', 'Try again later.')));
    await renderWithQuery(<FoodScreen />);
    await fireEvent.press(screen.getByTestId('diet-veg'));
    await fireEvent.press(screen.getByTestId('region-north_indian'));
    await fireEvent.press(screen.getByTestId('style-mixed'));
    await fireEvent.press(screen.getByText('Continue'));

    expect(await screen.findByText('Try again later.')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
  });
});

describe('Home and budget (mockup 11)', () => {
  const value = () => screen.getByTestId('Weekly grocery budget-value');
  const people = () => screen.getByTestId('people-count');
  const slide = (n: number) => fireEvent(screen.getByTestId('Weekly grocery budget'), 'valueChange', n);

  it('starts at Rs 1,000 for one person ("Just me") and shows the helper line', async () => {
    await renderWithQuery(<BudgetScreen />);

    expect(screen.getByText('How many people do you cook for?')).toBeTruthy();
    expect(people()).toHaveTextContent('Just me');
    expect(value()).toHaveTextContent('Rs 1,000');
    expect(screen.getByText('Rs 500')).toBeTruthy();
    expect(screen.getByText('Rs 8,000')).toBeTruthy();
    expect(screen.getByTestId('budget-helper')).toHaveTextContent('For 1 person, Rs 800 to Rs 1,500 a week is common');
    expect(screen.queryByTestId('budget-tight-note')).toBeNull();
  });

  it('draws the slider: a white thumb with a green border and a green filled part', async () => {
    await renderWithQuery(<BudgetScreen />);

    const thumb = screen.getByTestId('Weekly grocery budget-thumb');
    expect(thumb).toHaveStyle({ backgroundColor: '#FFFFFF', borderWidth: 2, borderColor: '#17734B' });
  });

  it('the default follows the number of people (Rs 1,000 each) until the user moves the budget', async () => {
    await renderWithQuery(<BudgetScreen />);

    await fireEvent.press(screen.getByTestId('people-plus'));
    expect(people()).toHaveTextContent('2 people');
    expect(value()).toHaveTextContent('Rs 2,000');
    await fireEvent.press(screen.getByTestId('people-plus'));
    expect(value()).toHaveTextContent('Rs 3,000');
    for (let i = 0; i < 7; i++) await fireEvent.press(screen.getByTestId('people-plus'));
    expect(people()).toHaveTextContent('10 people');
    expect(value()).toHaveTextContent('Rs 8,000'); // capped at the maximum
  });

  it('the minimum is Rs 500 for each person, and a budget below it is raised when people change', async () => {
    await renderWithQuery(<BudgetScreen />);

    await slide(500);
    expect(value()).toHaveTextContent('Rs 500');
    await fireEvent.press(screen.getByTestId('people-plus'));
    expect(screen.getAllByText('Rs 1,000')).toHaveLength(2); // the value and the new minimum label
    expect(value()).toHaveTextContent('Rs 1,000'); // raised to the new minimum
    expect(screen.getByTestId('Weekly grocery budget-minus').props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId('people-plus'));
    expect(value()).toHaveTextContent('Rs 1,500');
  });

  it('a budget the user chose is kept when people change, if it is still above the minimum', async () => {
    await renderWithQuery(<BudgetScreen />);

    await slide(4000);
    await fireEvent.press(screen.getByTestId('people-plus'));
    await fireEvent.press(screen.getByTestId('people-plus'));
    expect(value()).toHaveTextContent('Rs 4,000');
  });

  it('the + and - buttons change the budget by Rs 100', async () => {
    await renderWithQuery(<BudgetScreen />);

    await fireEvent.press(screen.getByTestId('Weekly grocery budget-plus'));
    expect(value()).toHaveTextContent('Rs 1,100');
    await fireEvent.press(screen.getByTestId('Weekly grocery budget-minus'));
    await fireEvent.press(screen.getByTestId('Weekly grocery budget-minus'));
    expect(value()).toHaveTextContent('Rs 900');
  });

  it('the helper line uses the people count, capped at the maximum', async () => {
    await renderWithQuery(<BudgetScreen />);

    await fireEvent.press(screen.getByTestId('people-plus'));
    expect(screen.getByTestId('budget-helper')).toHaveTextContent('For 2 people, Rs 1,600 to Rs 3,000 a week is common');
    for (let i = 0; i < 8; i++) await fireEvent.press(screen.getByTestId('people-plus'));
    expect(screen.getByTestId('budget-helper')).toHaveTextContent('For 10 people, Rs 8,000 to Rs 8,000 a week is common');
  });

  it('shows the tight-budget note below Rs 700 for each person, and does not block Continue', async () => {
    const fetchMock = setFetch(async () => jsonResponse(200, profileBody()));
    await renderWithQuery(<BudgetScreen />);

    await slide(700);
    expect(screen.queryByTestId('budget-tight-note')).toBeNull(); // exactly Rs 700: not tight
    await slide(600);
    expect(screen.getByTestId('budget-tight-note')).toHaveTextContent(
      'This is a tight budget. We will use more dal, chana, soya and eggs, and fewer paneer dishes.',
    );
    await fireEvent.press(screen.getByText('Continue'));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/about-you/health-check'));
    expect(sent(fetchMock).body).toMatchObject({ weeklyBudgetInr: 600 });
  });

  it('the tight-budget limit grows with people (Rs 700 each)', async () => {
    await renderWithQuery(<BudgetScreen />);

    await fireEvent.press(screen.getByTestId('people-plus')); // 2 people: tight below Rs 1,400
    await slide(1300);
    expect(screen.getByTestId('budget-tight-note')).toBeTruthy();
    await slide(1400);
    expect(screen.queryByTestId('budget-tight-note')).toBeNull();
  });

  it('saves with PUT /profile/budget (same fields as before) and goes to the health check', async () => {
    const fetchMock = setFetch(async () => jsonResponse(200, profileBody()));
    await renderWithQuery(<BudgetScreen />);

    await fireEvent.press(screen.getByTestId('people-plus'));
    await slide(3000);
    expect(value()).toHaveTextContent('Rs 3,000');
    await fireEvent.press(screen.getByTestId('treat-2'));
    await fireEvent.press(screen.getByText('Continue'));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/about-you/health-check'));
    expect(sent(fetchMock)).toEqual({
      url: 'http://10.0.2.2:4000/api/v1/profile/budget',
      method: 'PUT',
      body: { weeklyBudgetInr: 3000, householdSize: 2, treatMealsPerWeek: 2 },
    });
  });

  it('keeps the number of people between "Just me" and 10', async () => {
    await renderWithQuery(<BudgetScreen />);

    await fireEvent.press(screen.getByTestId('people-minus'));
    expect(people()).toHaveTextContent('Just me');
    expect(screen.getByLabelText('Fewer people').props.accessibilityState.disabled).toBe(true);
    for (let i = 0; i < 12; i++) await fireEvent.press(screen.getByTestId('people-plus'));
    expect(people()).toHaveTextContent('10 people');
  });
});

describe('Health check (one list, one yes/no)', () => {
  const eligible = async () => jsonResponse(200, { eligible: true, doctorMessage: false });
  const shown = () => screen.getAllByTestId(/^condition-/).map((row) => String(row.props.testID).replace('condition-', ''));
  const EVERYONE = ['kidney_or_liver', 'diabetes_or_insulin', 'high_cholesterol', 'eating_disorder'];
  const FULL = ['pregnant_or_breastfeeding', 'pcos', ...EVERYONE];

  it('male: does not list pregnancy, breastfeeding or PCOS', async () => {
    const fetchMock = setFetch(eligible);
    useProfileDraftStore.getState().setBody({ sex: 'male' });
    await renderWithQuery(<HealthCheckScreen />);

    expect(shown()).toEqual(EVERYONE);
    expect(screen.queryByText(/pregnant/i)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['female', 'other', 'prefer_not_to_say'] as const)('%s: lists everything', async (sex) => {
    setFetch(eligible);
    useProfileDraftStore.getState().setBody({ sex });
    await renderWithQuery(<HealthCheckScreen />);
    expect(shown()).toEqual(FULL);
  });

  it('app was closed midway: takes the gender from the server', async () => {
    const fetchMock = setFetch(async () => jsonResponse(200, profileBody({ sex: 'male' })));
    await renderWithQuery(<HealthCheckScreen />);

    expect(await screen.findByText('Kidney or liver disease')).toBeTruthy();
    expect(shown()).toEqual(EVERYONE);
    expect(fetchMock.mock.calls[0]![0]).toBe('http://10.0.2.2:4000/api/v1/profile');
  });

  it('gender cannot be loaded: lists everything', async () => {
    setFetch(async () => jsonResponse(500, errorBody('SERVER_ERROR', 'Try again later.')));
    await renderWithQuery(<HealthCheckScreen />);

    expect(await screen.findByText('Pregnant or breastfeeding')).toBeTruthy();
    expect(screen.getByText(/This helps us know if a plan is right for you\./)).toBeTruthy();
    expect(shown()).toEqual(FULL);
  });

  it('"No, none of these" sends one no and goes to Consents', async () => {
    const fetchMock = setFetch(eligible);
    useProfileDraftStore.getState().setBody({ sex: 'female' });
    await renderWithQuery(<HealthCheckScreen />);
    await fireEvent.press(screen.getByTestId('health-no'));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/about-you/consents'));
    expect(sent(fetchMock)).toEqual({
      url: 'http://10.0.2.2:4000/api/v1/profile/health-check',
      method: 'POST',
      body: { anyApply: false },
    });
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('"Yes, one or more" sends one yes and opens the doctor screen', async () => {
    const fetchMock = setFetch(async () => jsonResponse(200, { eligible: false, doctorMessage: true }));
    useProfileDraftStore.getState().setBody({ sex: 'female' });
    await renderWithQuery(<HealthCheckScreen />);
    await fireEvent.press(screen.getByTestId('health-yes'));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/about-you/doctor'));
    expect(sent(fetchMock).body).toEqual({ anyApply: true });
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('shows the API message and stays here when sending fails', async () => {
    setFetch(async () => jsonResponse(500, errorBody('SERVER_ERROR', 'Try again later.')));
    useProfileDraftStore.getState().setBody({ sex: 'male' });
    await renderWithQuery(<HealthCheckScreen />);
    await fireEvent.press(screen.getByTestId('health-no'));

    expect(await screen.findByText('Not saved. Try again later. Please tap your answer again.')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });
});

describe('Doctor screen (mockup 12b)', () => {
  it('shows the doctor message, hides "Save summary", and has one working button', async () => {
    await renderWithQuery(<DoctorScreen />);

    expect(screen.getByText("Let's check with your doctor first")).toBeTruthy();
    expect(screen.getByText(/It helps us know if a plan is right for you\./)).toBeTruthy();
    expect(screen.getByText('What you can do now')).toBeTruthy();
    // The web doctor screen sends people to this button.
    expect(screen.getByText('Change my answers')).toBeTruthy();
    expect(screen.getByTestId('icon-Stethoscope')).toBeTruthy();
    expect(screen.queryByText(/Save summary/)).toBeNull();
    expect(screen.queryByText('Browse Indian recipes, without targets')).toBeNull();
  });

  it('"Change my answers" and the back arrow both go back to the health check', async () => {
    await renderWithQuery(<DoctorScreen />);

    await fireEvent.press(screen.getByText('Change my answers'));
    expect(mockDismissTo).toHaveBeenCalledWith('/about-you/health-check');
    mockDismissTo.mockClear();
    await fireEvent.press(screen.getByLabelText('Back'));
    expect(mockDismissTo).toHaveBeenCalledWith('/about-you/health-check');
  });

  it('has a small "Log out" link', async () => {
    await renderWithQuery(<DoctorScreen />);

    await fireEvent.press(screen.getByTestId('doctor-logout'));

    await waitFor(() => expect(logout).toHaveBeenCalled());
  });
});

describe('Consents', () => {
  it('shows the error and sends nothing when the box is not ticked', async () => {
    const fetchMock = setFetch(async () => jsonResponse(200, profileBody()));
    await renderWithQuery(<ConsentsScreen />);

    await fireEvent.press(screen.getByText('Finish'));

    expect(await screen.findByText('You must accept data processing to continue')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('saves with PUT /profile/consents and lands on Home', async () => {
    const fetchMock = setFetch(async () => jsonResponse(200, profileBody()));
    await renderWithQuery(<ConsentsScreen />);

    await fireEvent.press(screen.getByTestId('consent-data'));
    await fireEvent.press(screen.getByText('Finish'));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/home'));
    expect(sent(fetchMock)).toEqual({
      url: 'http://10.0.2.2:4000/api/v1/profile/consents',
      method: 'PUT',
      body: { dataProcessing: true },
    });
  });

  it('shows the API message when saving fails', async () => {
    setFetch(async () => jsonResponse(403, errorBody('NOT_ELIGIBLE', 'Please consult a doctor.')));
    await renderWithQuery(<ConsentsScreen />);
    await fireEvent.press(screen.getByTestId('consent-data'));
    await fireEvent.press(screen.getByText('Finish'));

    expect(await screen.findByText('Please consult a doctor.')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });
});

describe('Routing: the first missing step', () => {
  const full = profileBody() as unknown as Profile;
  const without = (...keys: string[]): Profile => {
    const copy = { ...full } as Record<string, unknown>;
    for (const k of keys) delete copy[k];
    return copy as Profile;
  };

  it.each([
    ['no profile', null, '/goals'],
    ['no body', without('age'), '/about-you/body'],
    ['no activity', without('activityLevel'), '/about-you/activity'],
    ['no diet', without('dietType'), '/about-you/food'],
    ['no region', without('region'), '/about-you/food'],
    ['no budget', without('weeklyBudgetInr'), '/about-you/budget'],
    ['health check not answered', without('healthEligible'), '/about-you/health-check'],
    ['out of scope', { ...full, healthEligible: false }, '/about-you/doctor'],
    ['consent missing', { ...full, aboutYouComplete: false }, '/about-you/consents'],
    ['complete', full, '/plan'],
  ] as Array<[string, Profile | null, string]>)('%s -> %s', (_name, profile, expected) => {
    expect(destinationFor(profile)).toBe(expected);
  });

  it('Home resumes at the right step from GET /profile', async () => {
    const profile = { ...profileBody(), weeklyBudgetInr: undefined, householdSize: undefined, treatMealsPerWeek: undefined };
    setFetch(async () => jsonResponse(200, profile));
    await renderWithQuery(<HomeScreen />);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/about-you/budget'));
  });

  it('Home sends an out-of-scope user to the doctor screen', async () => {
    setFetch(async () => jsonResponse(200, profileBody({ healthEligible: false })));
    await renderWithQuery(<HomeScreen />);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/about-you/doctor'));
  });

  it('Home opens the Plan tab when About you is complete', async () => {
    setFetch(async () => jsonResponse(200, profileBody()));
    await renderWithQuery(<HomeScreen />);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/plan'));
    expect(mockReplace).toHaveBeenCalledTimes(1);
  });
});

describe('privacy: nothing from the new steps reaches storage', () => {
  function writtenToStorage() {
    return JSON.stringify([
      ...(AsyncStorage.setItem as jest.Mock).mock.calls,
      ...(AsyncStorage.multiSet as jest.Mock).mock.calls,
      ...(AsyncStorage.mergeItem as jest.Mock).mock.calls,
      ...(SecureStore.setItemAsync as jest.Mock).mock.calls,
    ]);
  }
  beforeEach(() => {
    (AsyncStorage.setItem as jest.Mock).mockClear();
    (AsyncStorage.multiSet as jest.Mock).mockClear();
    (AsyncStorage.mergeItem as jest.Mock).mockClear();
    (SecureStore.setItemAsync as jest.Mock).mockClear();
  });

  it('the health answer is not written to AsyncStorage or SecureStore', async () => {
    setFetch(async () => jsonResponse(200, { eligible: false, doctorMessage: true }));
    useProfileDraftStore.getState().setBody({ sex: 'female' });
    await renderWithQuery(<HealthCheckScreen />);
    await fireEvent.press(screen.getByTestId('health-yes'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/about-you/doctor'));

    const written = writtenToStorage();
    for (const key of ['anyApply', 'eligible', 'healthEligible']) {
      expect(written).not.toContain(key);
    }
  });

  it('food and budget answers are not written to storage', async () => {
    setFetch(async () => jsonResponse(200, profileBody()));
    await renderWithQuery(<FoodScreen />);
    await fireEvent.press(screen.getByTestId('diet-jain'));
    await fireEvent.press(screen.getByTestId('region-south_indian'));
    await fireEvent.press(screen.getByTestId('style-modern'));
    await fireEvent.press(screen.getByTestId('allergen-shellfish'));
    await fireEvent.press(screen.getByText('Continue'));
    await waitFor(() => expect(mockPush).toHaveBeenCalled());

    const written = writtenToStorage();
    for (const word of ['jain', 'south_indian', 'modern', 'shellfish']) expect(written).not.toContain(word);
  });

  it('the health check keeps no draft in the draft store', () => {
    expect(Object.keys(useProfileDraftStore.getState())).not.toContain('health');
    expect(Object.keys(useProfileDraftStore.getState())).not.toContain('healthCheck');
  });

  it('logout clears the food and budget drafts', () => {
    useProfileDraftStore.getState().setFood({ dietType: 'veg', region: 'gujarati' });
    useProfileDraftStore.getState().setBudget({ weeklyBudgetInr: 4000, householdSize: 4 });

    useAuthStore.getState().clearSession();

    expect(useProfileDraftStore.getState().food).toEqual({});
    expect(useProfileDraftStore.getState().budget).toEqual({});
  });
});
