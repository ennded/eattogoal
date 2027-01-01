import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ComponentProps } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import LoginScreen from '../app/(auth)/login';
import OtpScreen from '../app/(auth)/otp';
import ProfileScreen from '../app/(app)/(tabs)/profile';
import * as SecureStore from 'expo-secure-store';
import { getOtpRequest, getRefreshToken, saveOtpRequest, saveRefreshToken } from '../src/lib/secureStore';
import { useLoginDraftStore } from '../src/stores/loginDraftStore';
import { useAuthStore } from '../src/stores/authStore';
import { authBody, errorBody, jsonResponse, testUser } from '../test-utils/helpers';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockDismissTo = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
  useRouter: () => ({ push: mockPush, replace: mockReplace, dismissTo: mockDismissTo }),
  useLocalSearchParams: () => mockParams,
}));

const originalFetch = globalThis.fetch;
function setFetch(impl: (url: string, init?: RequestInit) => Promise<unknown>): jest.Mock {
  const fn = jest.fn(impl);
  // The login screen first asks which methods are on. Not counted in the calls of a test.
  const withConfig = async (url: string, init?: RequestInit) => (url.endsWith('/config') ? jsonResponse(200, { login: { phone: true, google: false } }) : fn(url, init));
  globalThis.fetch = withConfig as unknown as typeof fetch;
  return fn;
}
async function renderWithQuery(ui: ComponentProps<typeof QueryClientProvider>['children']) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

/** The login screen, with its form. */
async function renderLogin() {
  const view = await renderWithQuery(<LoginScreen />);
  await screen.findByLabelText('Phone number');
  return view;
}

/** Moves fake time forward one second at a time, so React can run the countdown effect after each tick. */
async function tick(ms: number) {
  for (let elapsed = 0; elapsed < ms; elapsed += 1000) {
    await act(async () => {
      await jest.advanceTimersByTimeAsync(Math.min(1000, ms - elapsed));
    });
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  useLoginDraftStore.getState().setDigits('');
  useAuthStore.setState({ status: 'signedOut', accessToken: null, user: null });
  setFetch(async () => jsonResponse(404, errorBody('NOT_FOUND', 'No')));
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  jest.useRealTimers();
});

const PHONE = '+919876543210';

describe('LoginScreen', () => {
  it('the same number within 60 seconds opens the code screen again, without a new code', async () => {
    const fetchMock = setFetch(async () => jsonResponse(200, { message: 'OTP sent' }));
    await saveOtpRequest({ phone: PHONE, resendAt: Date.now() + 40_000 });
    await renderLogin();
    // The number is filled in again after a restart.
    await waitFor(() => expect(screen.getByLabelText('Phone number').props.value).toBe('98765 43210'));
    await fireEvent.press(screen.getByText('Send code'));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith({ pathname: '/otp', params: { phone: PHONE } }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the typed number when the user goes back and comes again', async () => {
    const first = await renderLogin();
    await fireEvent.changeText(screen.getByLabelText('Phone number'), '98765');
    await fireEvent.press(screen.getByLabelText('Back'));
    expect(mockDismissTo).toHaveBeenCalledWith('/goals');
    await first.unmount();
    await renderLogin();
    expect(screen.getByLabelText('Phone number').props.value).toBe('98765');
  });

  it('shows an error for an invalid phone number and does not call the API', async () => {
    const fetchMock = setFetch(async () => jsonResponse(200, { message: 'OTP sent' }));
    await renderLogin();

    await fireEvent.changeText(screen.getByLabelText('Phone number'), '12345');
    await fireEvent.press(screen.getByText('Send code'));

    expect(await screen.findByText('Enter a valid 10-digit mobile number')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('sends the code for a valid phone and goes to the OTP screen', async () => {
    const fetchMock = setFetch(async () => jsonResponse(200, { message: 'OTP sent' }));
    await renderLogin();

    await fireEvent.changeText(screen.getByLabelText('Phone number'), '98765 43210');
    await fireEvent.press(screen.getByText('Send code'));

    await waitFor(() => expect(mockPush).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0]! as [string, RequestInit];
    expect(url).toBe('http://10.0.2.2:4000/api/v1/auth/otp/send');
    expect(JSON.parse(init.body as string)).toEqual({ phone: '+919876543210' });
    expect(init.headers).toMatchObject({ 'X-Client': 'mobile' });
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/otp', params: { phone: '+919876543210' } });
  });

  it('shows the API error message when sending fails', async () => {
    setFetch(async () => jsonResponse(429, errorBody('RATE_LIMITED', 'Please wait 60 seconds.')));
    await renderLogin();

    await fireEvent.changeText(screen.getByLabelText('Phone number'), '9876543210');
    await fireEvent.press(screen.getByText('Send code'));

    expect(await screen.findByText('Please wait 60 seconds.')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('passes devOtp to the OTP screen when the API returns it', async () => {
    setFetch(async () => jsonResponse(200, { message: 'OTP sent', devOtp: '123456' }));
    await renderLogin();

    await fireEvent.changeText(screen.getByLabelText('Phone number'), '9876543210');
    await fireEvent.press(screen.getByText('Send code'));

    await waitFor(() => expect(mockPush).toHaveBeenCalled());
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/otp',
      params: { phone: '+919876543210', devOtp: '123456' },
    });
  });
});

describe('OtpScreen', () => {
  beforeEach(() => {
    mockParams = { phone: '+919876543210' };
  });

  it('verifies a 6-digit code with X-Client: mobile, saves the refresh token, and goes home', async () => {
    const fetchMock = setFetch(async () => jsonResponse(200, authBody('access-1', 'refresh-1')));
    await renderWithQuery(<OtpScreen />);

    await fireEvent.changeText(screen.getByTestId('otp-input'), '123456');
    await fireEvent.press(screen.getByText('Verify and continue'));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/home'));
    const [url, init] = fetchMock.mock.calls[0]! as [string, RequestInit];
    expect(url).toBe('http://10.0.2.2:4000/api/v1/auth/otp/verify');
    expect(JSON.parse(init.body as string)).toEqual({ phone: '+919876543210', code: '123456' });
    expect(init.headers).toMatchObject({ 'X-Client': 'mobile' });
    expect(await getRefreshToken()).toBe('refresh-1');
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedIn', accessToken: 'access-1' });
  });

  it('keeps digits only when pasting, and cuts to 6', async () => {
    setFetch(async () => jsonResponse(200, authBody()));
    await renderWithQuery(<OtpScreen />);

    await fireEvent.changeText(screen.getByTestId('otp-input'), 'Code: 12 34 56 78');

    expect(screen.getByTestId('otp-input').props.value).toBe('123456');
  });

  it('shows the API error on screen for a wrong code', async () => {
    setFetch(async () => jsonResponse(400, errorBody('INVALID_OTP', 'That code is not right.')));
    await renderWithQuery(<OtpScreen />);

    await fireEvent.changeText(screen.getByTestId('otp-input'), '000000');
    await fireEvent.press(screen.getByText('Verify and continue'));

    expect(await screen.findByText('That code is not right.')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(await getRefreshToken()).toBeNull();
  });

  it('counts down from 0:60 and allows Resend only at 0', async () => {
    jest.useFakeTimers();
    await saveOtpRequest({ phone: PHONE, resendAt: Date.now() + 60_000 });
    await renderWithQuery(<OtpScreen />);

    expect(await screen.findByText('0:60')).toBeTruthy();
    expect(screen.queryByText('Resend')).toBeNull();

    await tick(1000);
    expect(screen.getByText('0:59')).toBeTruthy();

    await tick(58000);
    expect(screen.getByText('0:01')).toBeTruthy();
    expect(screen.queryByText('Resend')).toBeNull();
    await tick(1000);
    expect(screen.getByText('Resend')).toBeTruthy();
  });

  it('shows the time that is really left after the app was closed and opened again', async () => {
    jest.useFakeTimers();
    await saveOtpRequest({ phone: PHONE, resendAt: Date.now() + 60_000 });
    const first = await renderWithQuery(<OtpScreen />);
    expect(await screen.findByText('0:60')).toBeTruthy();
    await first.unmount();
    jest.setSystemTime(Date.now() + 25_000); // closed for 25 seconds: no tick ran
    await renderWithQuery(<OtpScreen />);
    expect(await screen.findByText('0:35')).toBeTruthy();
  });

  it('too many requests from this network: no code was sent, so the code screen does not open', async () => {
    setFetch(async () => jsonResponse(429, { error: { code: 'RATE_LIMITED', message: 'Please wait a moment, then try again.', details: { retryAfterSeconds: 600 } } }));
    await renderLogin();
    await fireEvent.changeText(screen.getByLabelText('Phone number'), '9876543210');
    await fireEvent.press(screen.getByText('Send code'));
    expect(await screen.findByText('Please wait a moment, then try again.')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('a server that still says no puts the countdown back', async () => {
    setFetch(async () => jsonResponse(429, { error: { code: 'TOO_MANY_REQUESTS', message: 'Please wait 42 seconds before asking for a new code', details: { retryAfterSeconds: 42 } } }));
    await renderWithQuery(<OtpScreen />);
    await fireEvent.press(await screen.findByText('Resend'));
    expect(await screen.findByText('Please wait 42 seconds before asking for a new code')).toBeTruthy();
    expect(screen.getByText('0:42')).toBeTruthy();
    expect(screen.queryByText('Resend')).toBeNull();
  });

  it('SecureStore gets only the number and the time, and both are removed after login', async () => {
    setFetch(async (url) => (url.endsWith('/otp/send') ? jsonResponse(200, { message: 'OTP sent', resendInSeconds: 60, devOtp: '246810' }) : jsonResponse(200, authBody())));
    await renderWithQuery(<OtpScreen />);
    await fireEvent.press(await screen.findByText('Resend'));
    expect(await screen.findByText('0:60')).toBeTruthy();
    expect(Object.keys((await getOtpRequest())!).sort()).toEqual(['phone', 'resendAt']);
    expect(JSON.stringify(jest.mocked(SecureStore.setItemAsync).mock.calls)).not.toContain('246810');

    await fireEvent.changeText(screen.getByTestId('otp-input'), '246810');
    await fireEvent.press(screen.getByText('Verify and continue'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/home'));
    expect(await getOtpRequest()).toBeNull();
  });

  it('resend calls send again and restarts the countdown', async () => {
    jest.useFakeTimers();
    const fetchMock = setFetch(async () => jsonResponse(200, { message: 'OTP sent' }));
    await renderWithQuery(<OtpScreen />);

    await tick(0);
    await fireEvent.press(await screen.findByText('Resend'));
    await tick(0);

    await waitFor(() => expect(screen.getByText('0:60')).toBeTruthy());
    expect(String(fetchMock.mock.calls[0]![0])).toMatch(/\/auth\/otp\/send$/);
  });

  describe('dev code banner', () => {
    it('is hidden when the API did not return devOtp', async () => {
      await renderWithQuery(<OtpScreen />);
      expect(screen.queryByTestId('dev-otp-banner')).toBeNull();
      expect(screen.queryByText('Fill code')).toBeNull();
    });

    it('shows "Dev code: 123456" and "Fill code" fills the boxes', async () => {
      mockParams = { phone: '+919876543210', devOtp: '123456' };
      await renderWithQuery(<OtpScreen />);

      expect(screen.getByText('Dev code: 123456')).toBeTruthy();
      await fireEvent.press(screen.getByText('Fill code'));

      expect(screen.getByTestId('otp-input').props.value).toBe('123456');
    });
  });
});

describe('ProfileScreen', () => {
  it('shows who is signed in, and Log out clears SecureStore', async () => {
    useAuthStore.getState().setSession('access-1', testUser);
    await saveRefreshToken('refresh-1');
    setFetch(async () => jsonResponse(204, null));
    await renderWithQuery(<ProfileScreen />);

    expect(screen.getByText(/Signed in as .*98765/)).toBeTruthy();
    await fireEvent.press(screen.getByText('Log out'));

    await waitFor(() => expect(useAuthStore.getState().status).toBe('signedOut'));
    expect(await getRefreshToken()).toBeNull();
  });
});
