import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import App from '../App';
import { useAuthStore } from '../stores/authStore';

// /delete-account for people who log in with Google. A mocked Google and a fake API only.

const answer = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
let answers: Record<string, () => unknown>;
let requests: { path: string; body: unknown }[];
let signIn: ((answer: { credential?: string }) => void) | undefined;
const initialize = vi.fn((options: { callback: NonNullable<typeof signIn> }) => void (signIn = options.callback));
const renderButton = vi.fn();

beforeEach(() => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'web-id');
  initialize.mockClear();
  signIn = undefined;
  window.google = { accounts: { id: { initialize, renderButton } as never } };
  requests = [];
  answers = {
    '/web/google/start': () => answer(200, { nonce: `nonce-${requests.length}` }),
    '/web/google/confirm': () => answer(200, { status: 'deleted', note: null }),
  };
  global.fetch = vi.fn(async (url: string, init: RequestInit) => {
    const path = String(url).replace('/api/v1/account/deletion', '');
    requests.push({ path, body: JSON.parse(String(init.body)) });
    return answers[path]!();
  }) as unknown as typeof fetch;
  useAuthStore.getState().clearAuth();
});
afterEach(() => {
  vi.unstubAllEnvs();
  delete window.google;
  document.head.querySelectorAll('script').forEach((script) => script.remove());
});

const open = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/delete-account']}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const click = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));
async function chooseAccount() {
  click(/continue with google/i);
  await waitFor(() => expect(signIn).toBeDefined());
  act(() => signIn!({ credential: 'google-token' }));
}
const paths = () => requests.map((r) => r.path);

describe('/delete-account with Google', () => {
  it('sign in, then a last button deletes. Google gets our one-time value', async () => {
    useAuthStore.getState().setAuth('access-1', { id: 'u1', role: 'user', googleId: 'g-1' });
    open();
    expect(document.querySelector('script[src*="accounts.google.com"]')).toBeNull();
    await chooseAccount();
    expect(initialize).toHaveBeenCalledWith(expect.objectContaining({ client_id: 'web-id', nonce: 'nonce-1' }));
    expect(paths()).toEqual(['/web/google/start']);
    click(/delete my account for ever/i);
    expect(await screen.findByText(/Your Eat2Goal account is now deleted/)).toBeInTheDocument();
    expect(requests[1]).toEqual({ path: '/web/google/confirm', body: { idToken: 'google-token' } });
    expect(useAuthStore.getState().user).toBeNull();
  });

  it('a Google account without an Eat2Goal account: says so. The next try gets a new one-time value', async () => {
    answers['/web/google/confirm'] = () => answer(404, { error: { code: 'NO_ACCOUNT', message: 'No Eat2Goal account uses this Google account. Nothing was deleted.' } });
    open();
    await chooseAccount();
    click(/delete my account for ever/i);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Nothing was deleted/);
    await chooseAccount();
    await screen.findByRole('button', { name: /delete my account for ever/i });
    expect(paths()).toEqual(['/web/google/start', '/web/google/confirm', '/web/google/start']);
  });

  it('Cancel goes back to the phone form and deletes nothing', async () => {
    open();
    await chooseAccount();
    click(/^cancel$/i);
    expect(screen.getByLabelText(/Phone number/)).toBeInTheDocument();
    expect(paths()).toEqual(['/web/google/start']);
  });

  it('Google cannot be loaded: a kind message, and the phone form is back', async () => {
    delete window.google;
    open();
    click(/continue with google/i);
    const script = await waitFor(() => {
      const found = document.querySelector('script[src*="accounts.google.com"]');
      expect(found).not.toBeNull();
      return found!;
    });
    fireEvent.error(script);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Google could not be loaded/);
    expect(screen.getByLabelText(/Phone number/)).toBeInTheDocument();
  });

  it('without a client ID the button is hidden, and the page points to the app', () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
    open();
    expect(screen.queryByRole('button', { name: /google/i })).toBeNull();
    expect(screen.getByText(/log in with Google.*Open the Eat2Goal app/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /send code to delete/i })).toBeInTheDocument();
  });
});
