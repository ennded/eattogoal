import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import App from '../App';
import { useAuthStore } from '../stores/authStore';
import { useGoalStore } from '../stores/goalStore';

// Login in the whole app, at its real addresses. A mocked Google and a fake API only.

const answer = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
const methods = (phone: boolean, google: boolean) => () => answer(200, { login: { phone, google } });
const loggedIn = (role: 'user' | 'admin', id = 'user-id-1') => () => answer(200, { accessToken: 'access-1', user: { id, role, googleId: 'g-1' } });
let answers: Record<string, () => unknown>;
let requests: { path: string; body: unknown }[];
let signIn: ((answer: { credential?: string }) => void) | undefined;
const initialize = vi.fn((options: { callback: NonNullable<typeof signIn> }) => void (signIn = options.callback));
const renderButton = vi.fn((parent: HTMLElement) => void (parent.textContent = 'Google button'));

beforeEach(() => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'web-id');
  initialize.mockClear();
  signIn = undefined;
  window.google = { accounts: { id: { initialize, renderButton } as never } };
  requests = [];
  answers = {
    '/config': methods(true, true),
    '/auth/otp/send': () => answer(200, { message: 'OTP sent' }),
    '/auth/otp/verify': loggedIn('user'),
    '/auth/google': loggedIn('user'),
    '/auth/refresh': () => answer(401, null),
    '/profile': () => answer(404, null),
  };
  global.fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const path = String(url).replace('/api/v1', '');
    requests.push({ path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return answers[path]?.() ?? answer(404, null);
  }) as unknown as typeof fetch;
  useAuthStore.getState().clearAuth();
  useGoalStore.getState().clearGoals();
});
afterEach(() => {
  vi.unstubAllEnvs();
  delete window.google;
  document.head.querySelectorAll('script').forEach((script) => script.remove());
});

const open = (path = '/login') =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const click = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const typePhone = async () => fireEvent.change(await screen.findByLabelText('Phone number'), { target: { value: '9876543210' } });
async function chooseAccount() {
  await waitFor(() => expect(signIn).toBeDefined());
  act(() => signIn!({ credential: 'google-token' }));
}
const paths = () => requests.map((r) => r.path);

describe('/login shows only the methods that work', () => {
  it('both: phone and Google', async () => {
    open();
    expect(await screen.findByRole('button', { name: /send code/i })).toBeInTheDocument();
    expect(await screen.findByText('Google button')).toBeInTheDocument();
    expect(screen.getByText('or')).toBeInTheDocument();
  });

  it('Google only: no phone form and no word about a code', async () => {
    answers['/config'] = methods(false, true);
    open();
    expect(await screen.findByText('Google button')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByText(/code|number/i)).toBeNull();
    expect(screen.queryByText('or')).toBeNull();
  });

  it('phone only: Google is not loaded', async () => {
    answers['/config'] = methods(true, false);
    open();
    expect(await screen.findByLabelText('Phone number')).toBeInTheDocument();
    expect(screen.queryByTestId('google-button')).toBeNull();
    expect(initialize).not.toHaveBeenCalled();
  });

  it.each([
    ['no method is on', methods(false, false), 'web-id'], ['only Google is on, but this build has no client ID', methods(false, true), ''],
  ])('%s: says so, without a dead button', async (_name, config, clientId) => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', clientId);
    answers['/config'] = config;
    open();
    expect(await screen.findByRole('alert')).toHaveTextContent(/not available right now/);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByTestId('google-button')).toBeNull();
  });

  it.each([['an error', () => answer(500, null)], ['a strange answer', () => answer(200, { login: {} })], ['offline', () => { throw new TypeError('offline'); }]])(
    '%s: no guess, only "Try again", which then works', async (_name, config) => {
      answers['/config'] = config;
      open();
      expect(await screen.findByRole('alert')).toHaveTextContent(/could not load/);
      expect(screen.queryByRole('textbox')).toBeNull();
      expect(screen.queryByTestId('google-button')).toBeNull();
      answers['/config'] = methods(false, true);
      click(/try again/i);
      expect(await screen.findByText('Google button')).toBeInTheDocument();
    });
});

describe('login by phone', () => {
  it('the button needs a right number, and then opens the code page', async () => {
    open();
    expect(await screen.findByRole('button', { name: /send code/i })).toBeDisabled();
    await typePhone();
    click(/send code/i);
    expect(await screen.findByText('Enter the code')).toBeInTheDocument();
    expect(screen.getByText('+919876543210')).toBeInTheDocument();
    expect(requests.find((r) => r.path === '/auth/otp/send')?.body).toEqual({ phone: '+919876543210' });
  });

  it('shows the message of the server', async () => {
    answers['/auth/otp/send'] = () => answer(429, { error: { message: 'Rate limited' } });
    open();
    await typePhone();
    click(/send code/i);
    expect(await screen.findByText('Rate limited')).toBeInTheDocument();
  });
});

describe('login with Google', () => {
  it('a new user: sends the token, saves the picked goals, and goes on to About you', async () => {
    useGoalStore.getState().setGoals('lose', []);
    open();
    await chooseAccount();
    await waitFor(() => expect(paths()).toContain('/profile'));
    expect(requests.find((r) => r.path === '/auth/google')?.body).toEqual({ idToken: 'google-token' });
    expect(requests.find((r) => r.path === '/profile/goals')?.body).toEqual({ mainGoal: 'lose', addOns: [] });
    expect(initialize.mock.calls[0]![0]).not.toHaveProperty('nonce');
    expect(useAuthStore.getState()).toMatchObject({ accessToken: 'access-1', user: { googleId: 'g-1' } });
    await waitFor(() => expect(screen.queryByText('Save your plan')).toBeNull());
  });

  it.each<[string, () => unknown]>([
    ['the saved answers cannot be opened', () => answer(500, { error: { code: 'PROFILE_UNREADABLE', message: "We can't open your saved answers right now. Nothing was changed. Please try again." } })],
    ['the server is down', () => answer(503, null)],
    ['offline', () => { throw new TypeError('offline'); }],
  ])('%s: a message with "Try again", never About you', async (name, broken) => {
    answers['/profile'] = broken;
    open();
    await chooseAccount();
    expect(await screen.findByText('We could not load your answers')).toBeInTheDocument();
    if (name.includes('opened')) expect(screen.getByRole('alert')).toHaveTextContent(/can't open your saved answers right now\. Nothing was changed/);
    click(/try again/i);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText(/How old are you|About you/i)).toBeNull();

    answers['/profile'] = () => answer(200, { aboutYouComplete: true, healthEligible: true });
    click(/try again/i);
    await waitFor(() => expect(screen.queryByText('We could not load your answers')).toBeNull());
    expect(await screen.findByRole('link', { name: 'Home' })).toBeInTheDocument();
  });

  it('the server refuses the token: says so, and nobody is logged in', async () => {
    answers['/auth/google'] = () => answer(401, { error: { message: 'Google sign-in could not be verified.' } });
    open();
    await chooseAccount();
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be verified/);
    expect(useAuthStore.getState().user).toBeNull();
  });

  it('Google cannot be loaded: a message and a button that tries again', async () => {
    const google = window.google;
    delete window.google;
    open();
    const script = await waitFor(() => {
      const found = document.querySelector('script[src*="accounts.google.com"]');
      expect(found).not.toBeNull();
      return found!;
    });
    fireEvent.error(script);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Google could not be loaded/);
    window.google = google;
    click(/try google again/i);
    expect(await screen.findByText('Google button')).toBeInTheDocument();
  });
});

describe('/admin', () => {
  it('a Google admin signs in and lands in the admin area', async () => {
    answers['/auth/google'] = loggedIn('admin');
    answers['/admin/foods'] = () => answer(200, []);
    open('/admin');
    await chooseAccount();
    await waitFor(() => expect(paths().some((path) => path.startsWith('/admin/foods'))).toBe(true));
    expect(screen.queryByText('This account is not an admin')).toBeNull();
  });

  it('a normal Google user is refused, loads nothing from the admin API, and sees only their own account ID', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    open('/admin');
    await chooseAccount();
    expect(await screen.findByText('This account is not an admin')).toBeInTheDocument();
    expect(screen.getByTestId('account-id')).toHaveTextContent(/^user-id-1$/);
    expect(document.body.textContent).not.toMatch(/g-1|access-1/);
    expect(paths().filter((path) => path.startsWith('/admin'))).toEqual([]);
    click(/copy account id/i);
    expect(await screen.findByText('Copied')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith('user-id-1');
    vi.unstubAllGlobals();
  });

  it('the ID is that of the user who is signed in now, not of the one before', async () => {
    useAuthStore.getState().setAuth('access-1', { id: 'user-id-1', role: 'user' });
    open('/admin');
    expect(screen.getByTestId('account-id')).toHaveTextContent('user-id-1');
    answers['/auth/google'] = loggedIn('user', 'user-id-2');
    click(/use another account/i);
    await chooseAccount();
    await waitFor(() => expect(screen.getByTestId('account-id')).toHaveTextContent('user-id-2'));
    expect(document.body.textContent).not.toContain('user-id-1');
  });

  it('by phone it works the same way', async () => {
    open('/admin');
    await typePhone();
    click(/send code/i);
    await screen.findByText('Enter the code');
    screen.getAllByRole('textbox').forEach((box) => fireEvent.change(box, { target: { value: '1' } }));
    click(/verify/i);
    expect(await screen.findByText('This account is not an admin')).toBeInTheDocument();
  });
});
