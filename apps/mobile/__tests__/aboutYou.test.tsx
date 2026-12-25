import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import type { ComponentProps } from 'react';
import ActivityScreen from '../app/(app)/about-you/activity';
import BodyScreen from '../app/(app)/about-you/body';
import BodySizeScreen from '../app/(app)/about-you/body-size';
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

const originalFetch = globalThis.fetch;
function setFetch(impl: (url: string, init?: RequestInit) => Promise<unknown>): jest.Mock {
  const fn = jest.fn(impl);
  globalThis.fetch = fn as unknown as typeof fetch;
  return fn;
}
async function renderWithQuery(ui: ComponentProps<typeof QueryClientProvider>['children']) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}
/** The age is typed after a tap on the wheel's middle number. */
async function typeAge(value: string) {
  if (!screen.queryByTestId('age-input')) await fireEvent.press(screen.getByTestId('age-row-27'));
  await fireEvent.changeText(screen.getByTestId('age-input'), value);
}
async function chooseSex(value: string) {
  await fireEvent.press(screen.getByTestId(`sex-${value}`));
}
async function moveSlider(label: string, value: number) {
  await fireEvent(screen.getByTestId(label), 'valueChange', value);
}

beforeEach(() => {
  jest.clearAllMocks();
  useProfileDraftStore.getState().reset();
  useAuthStore.setState({ status: 'signedIn', accessToken: 'access-1', user: testUser });
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('Body (gender and age)', () => {
  it('shows the mockup 07 content, and Back goes to Goals (never to the login)', async () => {
    await renderWithQuery(<BodyScreen />);

    expect(screen.getByText('Tell us a little about you')).toBeTruthy();
    expect(screen.getByText('Step 2 of 3')).toBeTruthy();
    for (const label of ['Male', 'Female', 'Other', 'Prefer not to say']) expect(screen.getByText(label)).toBeTruthy();
    expect(screen.getByText('Used only to calculate your plan. Never shared.')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Back'));
    expect(mockDismissTo).toHaveBeenCalledWith('/goals');
    expect(screen.queryByText(/Hi /)).toBeNull(); // greeting needs a name: hidden, as on the web
    expect(screen.queryByText('Your numbers')).toBeNull(); // live calories panel: hidden, as on the web
  });

  it('asks for gender and age when empty, and does not move on', async () => {
    await renderWithQuery(<BodyScreen />);

    await fireEvent.press(screen.getByText('Continue'));

    expect(await screen.findByText('Choose an option')).toBeTruthy();
    expect(screen.getByText('Enter your age')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('rejects an age under 18', async () => {
    await renderWithQuery(<BodyScreen />);

    await chooseSex('female');
    await typeAge('17');
    await fireEvent.press(screen.getByText('Continue'));

    expect(await screen.findByText('Must be at least 18')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('accepts a valid answer, keeps it in memory and goes to height and weight', async () => {
    await renderWithQuery(<BodyScreen />);

    await chooseSex('male');
    await typeAge('27');
    await fireEvent.press(screen.getByText('Continue'));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/about-you/body-size'));
    expect(useProfileDraftStore.getState().body).toEqual({ age: 27, sex: 'male' });
  });

  it('lets you tap a neighbour number to change the age', async () => {
    await renderWithQuery(<BodyScreen />);

    await typeAge('30');
    await fireEvent(screen.getByTestId('age-input'), 'blur');
    await fireEvent.press(screen.getByTestId('age-row-31'));

    expect(useProfileDraftStore.getState().body.age).toBe(31);
  });
});

describe('Height and weight', () => {
  beforeEach(() => {
    useProfileDraftStore.getState().setBody({ age: 27, sex: 'male' });
  });

  it('shows "—" until a slider is touched, and refuses to continue without a choice', async () => {
    const fetchMock = setFetch(async () => jsonResponse(200, profileBody()));
    await renderWithQuery(<BodySizeScreen />);

    expect(screen.getByTestId('Height (cm)-value')).toHaveTextContent('— cm');
    expect(screen.getByTestId('Weight (kg)-value')).toHaveTextContent('— kg');

    await fireEvent.press(screen.getByText('Continue'));

    expect(await screen.findByText('Move the slider to set your height')).toBeTruthy();
    expect(screen.getByText('Move the slider to set your weight')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('+ and - buttons set an exact height and weight, starting from a sensible value', async () => {
    const fetchMock = setFetch(async () => jsonResponse(200, profileBody()));
    await renderWithQuery(<BodySizeScreen />);

    await fireEvent.press(screen.getByTestId('Height (cm)-plus')); // from '—' to the start value
    expect(screen.getByTestId('Height (cm)-value')).toHaveTextContent('165 cm');
    await fireEvent.press(screen.getByTestId('Height (cm)-plus'));
    await fireEvent.press(screen.getByTestId('Height (cm)-plus'));
    await fireEvent.press(screen.getByTestId('Height (cm)-minus'));
    expect(screen.getByTestId('Height (cm)-value')).toHaveTextContent('166 cm');
    await fireEvent.press(screen.getByTestId('Weight (kg)-minus')); // from '—' to the start value
    expect(screen.getByTestId('Weight (kg)-value')).toHaveTextContent('60 kg');
    await fireEvent.press(screen.getByTestId('Weight (kg)-plus'));
    await fireEvent.press(screen.getByText('Continue'));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/about-you/activity'));
    expect(JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string)).toEqual({
      age: 27,
      sex: 'male',
      heightCm: 166,
      weightKg: 61,
    });
  });

  it('shows height in feet and inches, and still saves centimetres', async () => {
    const fetchMock = setFetch(async () => jsonResponse(200, profileBody()));
    await renderWithQuery(<BodySizeScreen />);

    await fireEvent.press(screen.getByTestId('unit-ft'));
    expect(screen.getByTestId('Height (ft)-value')).toHaveTextContent('—');
    await fireEvent.press(screen.getByTestId('Height (ft)-plus')); // start value: 5 ft 5 in
    expect(screen.getByTestId('Height (ft)-value')).toHaveTextContent('5 ft 5 in');
    await fireEvent.press(screen.getByTestId('Height (ft)-plus'));
    expect(screen.getByTestId('Height (ft)-value')).toHaveTextContent('5 ft 6 in');
    await fireEvent.press(screen.getByTestId('unit-cm')); // 66 in = 167.64 cm -> 168
    expect(screen.getByTestId('Height (cm)-value')).toHaveTextContent('168 cm');
    await fireEvent.press(screen.getByTestId('unit-ft'));
    await fireEvent(screen.getByTestId('Height (ft)'), 'valueChange', 70); // 5 ft 10 in
    expect(screen.getByTestId('Height (ft)-value')).toHaveTextContent('5 ft 10 in');
    await moveSlider('Weight (kg)', 70);
    await fireEvent.press(screen.getByText('Continue'));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/about-you/activity'));
    expect(JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string)).toMatchObject({ heightCm: 178, weightKg: 70 });
  });

  it('saves all four answers with PUT /profile/body and goes to Activity', async () => {
    const fetchMock = setFetch(async () => jsonResponse(200, profileBody()));
    await renderWithQuery(<BodySizeScreen />);

    await moveSlider('Height (cm)', 172);
    await moveSlider('Weight (kg)', 70);
    expect(screen.getByTestId('Height (cm)-value')).toHaveTextContent('172 cm');
    await fireEvent.press(screen.getByText('Continue'));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/about-you/activity'));
    const [url, init] = fetchMock.mock.calls[0]! as [string, RequestInit];
    expect(url).toBe('http://10.0.2.2:4000/api/v1/profile/body');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body as string)).toEqual({ age: 27, sex: 'male', heightCm: 172, weightKg: 70 });
    expect(init.headers).toMatchObject({ 'X-Client': 'mobile', Authorization: 'Bearer access-1' });
  });

  it('shows the API message and stays here when saving fails', async () => {
    setFetch(async () => jsonResponse(500, errorBody('SERVER_ERROR', 'Something broke on our side.')));
    await renderWithQuery(<BodySizeScreen />);

    await moveSlider('Height (cm)', 172);
    await moveSlider('Weight (kg)', 70);
    await fireEvent.press(screen.getByText('Continue'));

    expect(await screen.findByText('Something broke on our side.')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('has a back button, and starts again from gender and age if those answers are missing', async () => {
    useProfileDraftStore.getState().reset();
    await renderWithQuery(<BodySizeScreen />);

    expect(screen.getByLabelText('Back')).toBeTruthy();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/about-you/body'));
  });
});

describe('Activity', () => {
  it('asks for both answers when empty', async () => {
    const fetchMock = setFetch(async () => jsonResponse(200, profileBody()));
    await renderWithQuery(<ActivityScreen />);

    await fireEvent.press(screen.getByText('Continue'));

    expect(await screen.findByText('Pick how active you are')).toBeTruthy();
    expect(screen.getByText('Pick your workout days')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('saves with PUT /profile/activity and goes to Food', async () => {
    const fetchMock = setFetch(async () => jsonResponse(200, profileBody()));
    await renderWithQuery(<ActivityScreen />);

    await fireEvent.press(screen.getByTestId('level-active'));
    await fireEvent.press(screen.getByTestId('days-3'));
    await fireEvent.press(screen.getByText('Continue'));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/about-you/food'));
    const [url, init] = fetchMock.mock.calls[0]! as [string, RequestInit];
    expect(url).toBe('http://10.0.2.2:4000/api/v1/profile/activity');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body as string)).toEqual({ activityLevel: 'active', workoutDaysPerWeek: 3 });
  });

  it('accepts "No workouts" (0 days)', async () => {
    const fetchMock = setFetch(async () => jsonResponse(200, profileBody()));
    await renderWithQuery(<ActivityScreen />);

    await fireEvent.press(screen.getByTestId('level-sitting'));
    await fireEvent.press(screen.getByText('No workouts'));
    await fireEvent.press(screen.getByText('Continue'));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/about-you/food'));
    expect(JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string)).toEqual({
      activityLevel: 'sitting',
      workoutDaysPerWeek: 0,
    });
  });

  it('shows the API message and stays here when saving fails', async () => {
    setFetch(async () => jsonResponse(500, errorBody('SERVER_ERROR', 'Try again later.')));
    await renderWithQuery(<ActivityScreen />);

    await fireEvent.press(screen.getByTestId('level-light'));
    await fireEvent.press(screen.getByTestId('days-2'));
    await fireEvent.press(screen.getByText('Continue'));

    expect(await screen.findByText('Try again later.')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('has a back button, also when the app was reopened here', async () => {
    await renderWithQuery(<ActivityScreen />);

    await fireEvent.press(screen.getByLabelText('Back'));
    expect(mockDismissTo).toHaveBeenCalledWith('/about-you/body-size');
  });
});

describe('privacy: health answers stay in memory', () => {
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
    setFetch(async () => jsonResponse(200, profileBody()));
  });

  it('Body answers are not written to AsyncStorage or SecureStore', async () => {
    await renderWithQuery(<BodyScreen />);
    await chooseSex('female');
    await typeAge('41');
    await fireEvent.press(screen.getByText('Continue'));
    await waitFor(() => expect(mockPush).toHaveBeenCalled());

    const written = writtenToStorage();
    expect(written).not.toContain('female');
    expect(written).not.toContain('41');
  });

  it('Height and weight are not written to AsyncStorage or SecureStore', async () => {
    useProfileDraftStore.getState().setBody({ age: 41, sex: 'female' });
    await renderWithQuery(<BodySizeScreen />);
    await moveSlider('Height (cm)', 165);
    await moveSlider('Weight (kg)', 58);
    await fireEvent.press(screen.getByText('Continue'));
    await waitFor(() => expect(mockPush).toHaveBeenCalled());

    const written = writtenToStorage();
    expect(written).not.toContain('165');
    expect(written).not.toContain('58');
  });

  it('Activity answers are not written to AsyncStorage or SecureStore', async () => {
    await renderWithQuery(<ActivityScreen />);
    await fireEvent.press(screen.getByTestId('level-very_active'));
    await fireEvent.press(screen.getByTestId('days-5'));
    await fireEvent.press(screen.getByText('Continue'));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/about-you/food'));

    expect(writtenToStorage()).not.toContain('very_active');
  });

  it('the draft store has no persist middleware', () => {
    expect((useProfileDraftStore as unknown as { persist?: unknown }).persist).toBeUndefined();
  });

  it('clears the answers when the session ends (logout)', async () => {
    useProfileDraftStore.getState().setBody({ age: 33, sex: 'male', heightCm: 180, weightKg: 80 });
    useProfileDraftStore.getState().setActivity({ activityLevel: 'light', workoutDaysPerWeek: 2 });

    useAuthStore.getState().clearSession();

    expect(useProfileDraftStore.getState().body).toEqual({});
    expect(useProfileDraftStore.getState().activity).toEqual({});
  });
});
