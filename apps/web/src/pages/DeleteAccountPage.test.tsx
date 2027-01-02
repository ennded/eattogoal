import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import App from '../App';
import { useAuthStore } from '../stores/authStore';

// The public page, opened at its real address. Fake API only.

const answer = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
let answers: Record<string, () => unknown>;
let requests: { path: string; init: RequestInit }[];
/** GET /config. */
let config: () => unknown;

beforeEach(async () => {
  requests = [];
  config = () => answer(200, { login: { phone: true, google: false } });
  answers = {
    '/web/otp': () => answer(200, { message: 'OTP sent', resendInSeconds: 60 }),
    '/web/confirm': () => answer(200, { status: 'deleted', note: null }),
  };
  global.fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (String(url) === '/api/v1/config') return config();
    const path = String(url).replace('/api/v1/account/deletion', '');
    requests.push({ path, init });
    return answers[path]!();
  }) as unknown as typeof fetch;
  useAuthStore.getState().clearAuth();
  open();
  await screen.findByLabelText(/Phone number/);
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
async function askCode() {
  fireEvent.change(screen.getByLabelText(/Phone number/), { target: { value: '9876543210' } });
  click(/send code to delete/i);
  await screen.findByLabelText('6-digit code');
}
async function confirm(code = '123456') {
  fireEvent.change(screen.getByLabelText('6-digit code'), { target: { value: code } });
  click(/delete my account for ever/i);
}

describe('/delete-account', () => {
  it('opens without a login, and says it is permanent and what is deleted before any code', () => {
    expect(screen.getByRole('heading', { name: 'Delete your account' })).toBeInTheDocument();
    expect(screen.getByText(/This is permanent/)).toBeInTheDocument();
    expect(screen.getByText('What we delete')).toBeInTheDocument();
    expect(screen.getByText('What stays')).toBeInTheDocument();
    // Google login is off here.
    expect(screen.queryByText(/log in with Google/)).toBeNull();
    expect(screen.getByRole('button', { name: /send code to delete/i })).toBeDisabled();
    expect(document.title).toBe('Delete your Eat2Goal account');
    expect(requests).toEqual([]);
  });

  it('number, code, done. The words fit a number with and without an account', async () => {
    await askCode();
    await confirm();
    expect(await screen.findByText(/If this number had an Eat2Goal account, it is now deleted/)).toBeInTheDocument();
    expect(requests.map((r) => [r.path, JSON.parse(String(r.init.body))])).toEqual([
      ['/web/otp', { phone: '+919876543210' }],
      ['/web/confirm', { phone: '+919876543210', code: '123456' }],
    ]);
  });

  it('a wrong code can be typed again', async () => {
    answers['/web/confirm'] = () => answer(400, { error: { code: 'OTP_WRONG', message: 'Wrong OTP. 4 attempts remaining.' } });
    await askCode();
    await confirm('000000');
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong OTP');
    expect(screen.getByLabelText('6-digit code')).toBeInTheDocument();
  });

  it('not finished: Try again needs no new code. An old order gets a note', async () => {
    answers['/web/confirm'] = () => answer(202, { status: 'deleting', retryToken: 'retry-1' });
    answers['/retry'] = () => answer(200, { status: 'deleted', note: 'Check your orders in the Swiggy app.' });
    await askCode();
    await confirm();
    expect(await screen.findByText('Not finished yet')).toBeInTheDocument();
    click(/try again/i);
    expect(await screen.findByText('Check your orders in the Swiggy app.')).toBeInTheDocument();
    expect(JSON.parse(String(requests.at(-1)!.init.body))).toEqual({ retryToken: 'retry-1' });
  });

  it('too many codes: says so and stays on the number. A code from a moment ago still works', async () => {
    answers['/web/otp'] = () => answer(429, { error: { code: 'RATE_LIMITED', message: 'Too many codes were sent to this number.' } });
    fireEvent.change(screen.getByLabelText(/Phone number/), { target: { value: '9876543210' } });
    click(/send code to delete/i);
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many codes');
    answers['/web/otp'] = () => answer(429, { error: { code: 'TOO_MANY_REQUESTS', message: 'Wait', details: { retryAfterSeconds: 40 } } });
    click(/send code to delete/i);
    expect(await screen.findByLabelText('6-digit code')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /resend code in 40 s/i })).toBeDisabled();
  });

  it('a login of the same number in this browser ends too', async () => {
    useAuthStore.getState().setAuth('access-1', { id: 'u1', role: 'user', phone: '+919876543210' });
    await askCode();
    await confirm();
    await waitFor(() => expect(useAuthStore.getState().user).toBeNull());
  });
});

describe('/delete-account when the login methods are not known', () => {
  beforeEach(cleanup);

  it('the server does not answer: no form and no guess, only "Try again", which then shows the form', async () => {
    config = () => answer(500, null);
    open();
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not load/);
    expect(screen.queryByLabelText(/Phone number/)).toBeNull();
    expect(screen.queryByRole('button', { name: /send code|google/i })).toBeNull();
    config = () => answer(200, { login: { phone: true, google: false } });
    click(/try again/i);
    expect(await screen.findByLabelText(/Phone number/)).toBeInTheDocument();
  });

  it('no method is on: says so, without a dead button', async () => {
    config = () => answer(200, { login: { phone: false, google: false } });
    open();
    expect(await screen.findByRole('alert')).toHaveTextContent(/not available right now/);
    expect(screen.queryByRole('button', { name: /send code|google/i })).toBeNull();
  });
});
