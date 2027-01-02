import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { CONSENT_TEXT, CONTACT_EMAIL, LEGAL_UPDATED, NEVER_SOLD_TEXT, OWNER_NAME } from '@eat2goal/shared';
import App from '../../App';
import { useAuthStore } from '../../stores/authStore';
import { Step6Consents } from '../about-you/Step6Consents';

// The public pages and the links to them, in the whole app and without a login. A fake API only.

const fetchMock = vi.fn();
const originalFetch = global.fetch;
beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue({ ok: true, status: 200, json: async () => ({ login: { phone: true, google: true } }) });
  global.fetch = fetchMock as unknown as typeof fetch;
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  useAuthStore.getState().clearAuth();
});
afterEach(() => {
  global.fetch = originalFetch;
  vi.restoreAllMocks();
});

const open = (path: string) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const href = (name: string) => screen.getByRole('link', { name }).getAttribute('href');
const heading = (name: string) => screen.findByRole('heading', { level: 1, name });
const pageText = () => screen.getByRole('main').textContent ?? '';

describe.each([
  ['/privacy', 'Privacy policy', 'Read our Terms', '/terms'],
  ['/terms', 'Terms', 'Read our Privacy policy', '/privacy'],
])('%s', (path, title, otherLink, otherPath) => {
  it('opens without a login and asks the server for nothing', async () => {
    open(path);
    expect(await heading(title)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('has the owner, the contact, the date, 18+ and working links', async () => {
    open(path);
    await heading(title);
    expect(pageText()).toContain(OWNER_NAME);
    expect(pageText()).toContain(LEGAL_UPDATED);
    expect(pageText()).toMatch(/18 or older/);
    for (const link of screen.getAllByRole('link', { name: CONTACT_EMAIL })) expect(link.getAttribute('href')).toBe('mailto:eat2goal@gmail.com');
    expect(href(otherLink)).toBe(otherPath);
  });
});

describe('/privacy', () => {
  it('names everyone who gets data, the IP address in the logs, and the backups', async () => {
    open('/privacy');
    await heading('Privacy policy');
    for (const who of [/Google\./, /hosts our database/, /hosts our server/, /Swiggy, only if you connect it/, /Blinkit, Zepto or BigBasket, only when you tap/]) {
      expect(pageText()).toMatch(who);
    }
    expect(pageText()).toMatch(/Server logs: your IP address/);
    expect(pageText()).toMatch(/Server logs and backups: they are removed later/);
  });

  it('says what is encrypted, who has the key, and what is not encrypted', async () => {
    open('/privacy');
    await heading('Privacy policy');
    const claims = screen.getAllByRole('listitem').map((row) => row.textContent ?? '').filter((row) => /encrypt/i.test(row));
    expect(claims).toHaveLength(3);
    expect(claims[0]).toMatch(/^Your saved Swiggy login is encrypted/);
    for (const field of ['name', 'age', 'gender', 'height', 'weight log', 'goal', 'activity', 'workout days', 'daily targets', 'diet', 'allergies', 'dislike, avoid or want', 'health check']) {
      expect(claims[1]).toContain(field);
    }
    expect(claims[2]).toMatch(/^Not encrypted this way: .*region.*budget.*pinned meals.*daily totals.*dish ratings.*grocery lists.*could read these.*hint about your calories, diet or allergies/);
    expect(pageText()).toMatch(/The key is not in the database\. Our server has it/);
  });

  it('leads to the delete page', async () => {
    open('/privacy');
    fireEvent.click(await screen.findByRole('link', { name: 'delete your account on this website' }));
    expect(await heading('Delete your account')).toBeTruthy();
  });
});

it('/terms says what it must', async () => {
  open('/terms');
  await heading('Terms');
  for (const words of [/not medical advice/, /Talk to a doctor/, /Kidney or liver disease/, /are estimates/, /check the allergens on the pack/, /between you and Swiggy/]) {
    expect(pageText()).toMatch(words);
  }
  expect(href('delete your account')).toBe('/delete-account');
});

describe('the links to them', () => {
  it.each([
    ['Terms', '/terms', 'Terms'],
    ['Privacy policy', '/privacy', 'Privacy policy'],
  ])('login: %s', async (name, path, title) => {
    open('/login');
    await screen.findByLabelText('Phone number');
    expect(href(name)).toBe(path);
    fireEvent.click(screen.getByRole('link', { name }));
    expect(await heading(title)).toBeTruthy();
  });

  it('consent step: the agreed words, a box that is not ticked, and the link', () => {
    render(
      <MemoryRouter>
        <Step6Consents onNext={vi.fn()} />
      </MemoryRouter>,
    );
    expect((screen.getByRole('checkbox', { name: CONSENT_TEXT }) as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText(new RegExp(NEVER_SOLD_TEXT)).textContent).toBe('We never sell your data. Read our Privacy policy.');
    expect(href('Privacy policy')).toBe('/privacy');
    expect(document.body.textContent).not.toMatch(/encrypt|securely/i);
  });
});
