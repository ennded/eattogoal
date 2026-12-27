import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import LoginScreen from '../app/(auth)/login';
import { getRefreshToken } from '../src/lib/secureStore';
import { useAuthStore } from '../src/stores/authStore';
import { useLoginDraftStore } from '../src/stores/loginDraftStore';
import { authBody, errorBody, jsonResponse } from '../test-utils/helpers';

// "Continue with Google" on the login screen. A mocked Google and a fake API only.

const mockReplace = jest.fn();
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
  useRouter: () => ({ push: mockPush, replace: mockReplace, dismissTo: jest.fn() }),
}));

const mockGoogle = { configure: jest.fn(), checkPlayServices: jest.fn(), presentExplicitSignIn: jest.fn(), signOut: jest.fn() };
jest.mock('react-native-nitro-google-signin', () => ({ GoogleOneTapSignIn: mockGoogle }));

const originalFetch = globalThis.fetch;
let calls: { path: string; body: unknown }[];
let answers: Record<string, () => unknown>;
const logs = ['log', 'info', 'warn', 'error', 'debug'] as const;

beforeEach(() => {
  jest.clearAllMocks();
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'web-id';
  useLoginDraftStore.getState().setDigits('');
  useAuthStore.setState({ status: 'signedOut', accessToken: null, user: null });
  mockGoogle.checkPlayServices.mockResolvedValue(undefined);
  mockGoogle.signOut.mockResolvedValue(undefined);
  mockGoogle.presentExplicitSignIn.mockResolvedValue({ type: 'success', data: { idToken: 'google-token' } });
  calls = [];
  answers = {
    '/auth/google': () => jsonResponse(200, authBody()),
    '/auth/otp/send': () => jsonResponse(200, { message: 'OTP sent' }),
    '/health': () => jsonResponse(200, { status: 'ok' }),
  };
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit) => {
    const path = url.split('/api/v1')[1]!;
    calls.push({ path, body: init.body ? JSON.parse(String(init.body)) : undefined });
    return answers[path]?.() ?? jsonResponse(404, errorBody('NOT_FOUND', 'No'));
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  jest.restoreAllMocks();
});

async function open() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: 0 } } });
  await render(
    <QueryClientProvider client={client}>
      <LoginScreen />
    </QueryClientProvider>,
  );
}
const tap = async () => fireEvent.press(await screen.findByTestId('google-login'));
const failWith = (code: string) => mockGoogle.presentExplicitSignIn.mockRejectedValue(Object.assign(new Error('native text'), { code }));
const offline = () => {
  throw new Error('offline');
};

describe('Continue with Google', () => {
  it('logs in with our own tokens. The Google token is not kept on the phone, and never logged', async () => {
    const spies = logs.map((name) => jest.spyOn(console, name).mockImplementation(() => undefined));
    await open();
    await tap();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/home'));
    expect(calls[0]).toEqual({ path: '/auth/google', body: { idToken: 'google-token' } });
    expect(mockGoogle.configure).toHaveBeenCalledWith({ webClientId: 'web-id', nonce: null });
    expect(mockGoogle.signOut).toHaveBeenCalled();
    expect(useAuthStore.getState().status).toBe('signedIn');
    expect(await getRefreshToken()).toBe('refresh-1');
    for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toContain('google-token');
  });

  it.each([
    ['closed the window', () => mockGoogle.presentExplicitSignIn.mockResolvedValue({ type: 'cancelled', data: null })],
    ['cancelled as an error', () => failWith('SIGN_IN_CANCELLED')],
  ])('%s: back on the screen, no error, no request', async (_name, set) => {
    set();
    await open();
    await tap();
    await waitFor(() => expect(mockGoogle.presentExplicitSignIn).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('google-login').props.accessibilityState.busy).toBe(false));
    expect(screen.queryByTestId('google-error')).toBeNull();
    expect(calls).toEqual([]);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it.each([
    ['no Google account', () => mockGoogle.presentExplicitSignIn.mockResolvedValue({ type: 'noSavedCredentialFound', data: null }), /no Google account on this phone/],
    ['old Play services', () => mockGoogle.checkPlayServices.mockRejectedValue(Object.assign(new Error('x'), { code: 'PLAY_SERVICES_NOT_AVAILABLE' })), /Play services/],
    ['wrong set-up', () => failWith('DEVELOPER_ERROR'), /does not work in this version/],
    ['another problem', () => failWith('ONE_TAP_START_FAILED'), /did not work/],
  ])('%s: a kind message that names the phone number', async (_name, set, message) => {
    set();
    await open();
    await tap();
    expect(await screen.findByTestId('google-error')).toHaveTextContent(message);
    expect(screen.getByTestId('google-error')).toHaveTextContent(/use your phone number/);
    expect(screen.queryByText(/native text/)).toBeNull();
  });

  it('no internet: says so, before and after the Google window', async () => {
    answers['/health'] = offline;
    answers['/auth/google'] = offline;
    failWith('ONE_TAP_START_FAILED');
    await open();
    await tap();
    expect(await screen.findByText(/No internet connection/)).toBeTruthy();
    mockGoogle.presentExplicitSignIn.mockResolvedValue({ type: 'success', data: { idToken: 'google-token' } });
    await tap();
    expect(await screen.findByText(/Cannot reach the server/)).toBeTruthy();
    expect(useAuthStore.getState().status).toBe('signedOut');
  });

  it('the server refuses the token: shows its message and stays logged out', async () => {
    answers['/auth/google'] = () => jsonResponse(401, errorBody('INVALID_GOOGLE_TOKEN', 'Google sign-in could not be verified. Please try again.'));
    await open();
    await tap();
    expect(await screen.findByTestId('google-error')).toHaveTextContent(/could not be verified/);
    expect(await getRefreshToken()).toBeNull();
  });

  it('without a client ID the button is hidden, and phone login works', async () => {
    delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
    await open();
    expect(screen.queryByTestId('google-login')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Phone number'), '9876543210');
    await fireEvent.press(screen.getByTestId('send-code'));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith({ pathname: '/otp', params: { phone: '+919876543210' } }));
    expect(mockGoogle.configure).not.toHaveBeenCalled();
  });
});
