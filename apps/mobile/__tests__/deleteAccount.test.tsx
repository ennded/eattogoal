import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import DeleteAccountScreen from '../app/(app)/delete-account';
import DoctorScreen from '../app/(app)/about-you/doctor';
import ProfileScreen from '../app/(app)/(tabs)/profile';
import { queryClient } from '../src/lib/queryClient';
import { getRefreshToken, saveRefreshToken } from '../src/lib/secureStore';
import { useAuthStore } from '../src/stores/authStore';
import { useGoalStore } from '../src/stores/goalStore';
import { errorBody, jsonResponse, profileBody, testUser } from '../test-utils/helpers';

// Delete account in the app. Fake API and a mock user only.

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
  useRouter: () => ({ replace: jest.fn(), push: mockPush, canGoBack: () => true, back: mockBack, dismissTo: jest.fn() }),
}));

const INFO = 'GET /account/deletion';
const SEND = 'POST /account/deletion/otp';
const CONFIRM = 'POST /account/deletion/confirm';
const RETRY = 'POST /account/deletion/retry';
let answers: Record<string, () => unknown>;
let requests: { call: string; body: unknown; auth: string | undefined }[];
const originalFetch = globalThis.fetch;
let client: QueryClient;

beforeEach(async () => {
  jest.clearAllMocks();
  useAuthStore.setState({ status: 'signedIn', accessToken: 'access-1', user: testUser });
  await saveRefreshToken('refresh-1');
  requests = [];
  answers = {
    [INFO]: () => jsonResponse(200, { available: true, waitMessage: null, note: null }),
    [SEND]: () => jsonResponse(200, { message: 'OTP sent', resendInSeconds: 60, devOtp: '123456' }),
    [CONFIRM]: () => jsonResponse(200, { status: 'deleted', note: null }),
    'GET /profile': () => jsonResponse(200, profileBody()),
  };
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit) => {
    const call = `${init.method} ${url.split('/api/v1')[1]}`;
    requests.push({ call, body: init.body ? JSON.parse(String(init.body)) : undefined, auth: (init.headers as Record<string, string>).Authorization });
    return answers[call]?.() ?? jsonResponse(404, errorBody('FEATURE_DISABLED', 'Off'));
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  client.clear();
});

async function open(Screen: () => React.JSX.Element) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { gcTime: 0 } } });
  await render(
    <QueryClientProvider client={client}>
      <Screen />
    </QueryClientProvider>,
  );
}
const press = async (id: string) => fireEvent.press(await screen.findByTestId(id));
const calls = (call: string) => requests.filter((r) => r.call === call);
async function typeCode(code = '123456') {
  await press('delete-send');
  await fireEvent.changeText(await screen.findByTestId('otp-input'), code);
  await press('delete-confirm');
}

describe('Delete account', () => {
  it('says that it is permanent and what is deleted before any code is sent', async () => {
    await open(DeleteAccountScreen);
    expect(await screen.findByTestId('delete-permanent')).toHaveTextContent(/This is permanent/);
    expect(screen.getByText('What we delete')).toBeTruthy();
    expect(screen.getByText('Your weight log and daily targets')).toBeTruthy();
    expect(screen.getByText('What stays')).toBeTruthy();
    expect(screen.getByText(/we send a code to \+91 98765 43210/)).toBeTruthy();
    expect(calls(SEND)).toHaveLength(0);
    await press('delete-cancel');
    expect(mockBack).toHaveBeenCalled();
    expect(requests.map((r) => r.call)).toEqual([INFO]);
  });

  it('code, then deleted: the login leaves the phone at once, and Done opens the start', async () => {
    useGoalStore.setState({ mainGoal: 'lose', addOns: [] });
    queryClient.setQueryData(['plan', 'u1'], { any: true });
    await open(DeleteAccountScreen);
    await press('delete-send');
    // Also said next to the code.
    expect(await screen.findByText(/Sent to .* This is permanent/)).toBeTruthy();
    expect(screen.getByTestId('delete-confirm').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.changeText(screen.getByTestId('otp-input'), '123456');
    await press('delete-confirm');
    expect(await screen.findByText('Your account is deleted')).toBeTruthy();
    expect(calls(CONFIRM).map((r) => r.body)).toEqual([{ code: '123456' }]);
    expect(await getRefreshToken()).toBeNull();
    expect(queryClient.getQueryData(['plan', 'u1'])).toBeUndefined();
    await press('delete-done');
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedOut', user: null, accessToken: null });
    expect(useGoalStore.getState().mainGoal).toBeNull();
  });

  it('a wrong code: says so, stays logged in, and can be typed again', async () => {
    answers[CONFIRM] = () => jsonResponse(400, errorBody('OTP_WRONG', 'Wrong OTP. 4 attempts remaining.'));
    await open(DeleteAccountScreen);
    await typeCode('000000');
    expect(await screen.findByTestId('delete-error')).toHaveTextContent('Wrong OTP. 4 attempts remaining.');
    expect(await getRefreshToken()).toBe('refresh-1');
    await fireEvent.changeText(screen.getByTestId('otp-input'), '123456');
    expect(screen.queryByTestId('delete-error')).toBeNull();
  });

  it('not finished: Try again goes on without a new code and without the old login', async () => {
    answers[CONFIRM] = () => jsonResponse(202, { status: 'deleting', retryToken: 'retry-1' });
    answers[RETRY] = () => jsonResponse(503, errorBody('X', 'Still down'));
    await open(DeleteAccountScreen);
    await typeCode();
    expect(await screen.findByText('Not finished yet')).toBeTruthy();
    await press('delete-retry');
    expect(await screen.findByTestId('delete-error')).toHaveTextContent('Still down');
    answers[RETRY] = () => jsonResponse(200, { status: 'deleted', note: null });
    await press('delete-retry');
    expect(await screen.findByText('Your account is deleted')).toBeTruthy();
    expect(calls(RETRY)[0]).toMatchObject({ body: { retryToken: 'retry-1' }, auth: undefined });
    expect(calls(SEND)).toHaveLength(1);
  });

  it('a Swiggy order in progress: explains it, sends no code, and can check again', async () => {
    answers[INFO] = () => jsonResponse(200, { available: true, waitMessage: 'You have a Swiggy order in progress.', note: null });
    await open(DeleteAccountScreen);
    expect(await screen.findByTestId('delete-wait')).toHaveTextContent(/order in progress/);
    expect(screen.queryByTestId('delete-send')).toBeNull();
    answers[INFO] = () => jsonResponse(200, { available: true, waitMessage: null, note: 'We could not confirm your last order.' });
    await press('delete-check-order');
    expect(await screen.findByTestId('delete-send')).toBeTruthy();
    expect(screen.getByTestId('delete-note')).toHaveTextContent(/could not confirm/);
  });

  it('a Google-only account sees "not available yet"', async () => {
    answers[INFO] = () => jsonResponse(200, { available: false, waitMessage: null, note: null });
    await open(DeleteAccountScreen);
    expect(await screen.findByTestId('delete-not-available')).toHaveTextContent(/Not available yet.*Google/);
    expect(screen.queryByTestId('delete-send')).toBeNull();
  });

  it('offline: nothing was deleted, and it can be loaded again', async () => {
    answers[INFO] = () => {
      throw new Error('offline');
    };
    await open(DeleteAccountScreen);
    expect(await screen.findByText(/Nothing was deleted/)).toBeTruthy();
    answers[INFO] = () => jsonResponse(200, { available: true, waitMessage: null, note: null });
    await press('delete-reload');
    expect(await screen.findByTestId('delete-send')).toBeTruthy();
  });

  it('a code sent a moment ago is still good, but too many codes do not open the code step', async () => {
    answers[SEND] = () => jsonResponse(429, { error: { code: 'RATE_LIMITED', message: 'Too many', details: { retryAfterSeconds: 1800 } } });
    await open(DeleteAccountScreen);
    await press('delete-send');
    expect(await screen.findByTestId('delete-error')).toHaveTextContent(/30 minutes/);
    expect(screen.queryByTestId('otp-input')).toBeNull();
    answers[SEND] = () => jsonResponse(429, { error: { code: 'TOO_MANY_REQUESTS', message: 'Wait', details: { retryAfterSeconds: 40 } } });
    await press('delete-send');
    expect(await screen.findByTestId('otp-input')).toBeTruthy();
    expect(screen.getByTestId('delete-countdown')).toHaveTextContent(/0:(40|39)/);
  });
});

describe('The way to it', () => {
  it('from Profile, and from the doctor screen for users without a Profile tab', async () => {
    await open(ProfileScreen);
    await press('open-delete-account');
    expect(mockPush).toHaveBeenCalledWith('/delete-account');
    await act(async () => screen.unmount());
    mockPush.mockClear();
    await open(DoctorScreen);
    await press('doctor-delete');
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/delete-account'));
  });
});
