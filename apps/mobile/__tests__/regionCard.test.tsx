import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { RegionCard } from '../src/components/RegionCard';
import { useAuthStore } from '../src/stores/authStore';
import { errorBody, jsonResponse, profileBody, testUser } from '../test-utils/helpers';

const originalFetch = globalThis.fetch;
let sent: { call: string; body: unknown }[];
let failSave: boolean;

beforeEach(() => {
  useAuthStore.setState({ status: 'signedIn', accessToken: 'access-1', user: testUser });
  sent = [];
  failSave = false;
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit = {}) => {
    const call = `${init.method ?? 'GET'} ${String(url).split('/api/v1')[1]}`;
    if (call === 'GET /profile') return jsonResponse(200, profileBody());
    if (call !== 'PUT /profile/region') throw new Error(`Unexpected call: ${call}`);
    const body = JSON.parse(String(init.body)) as object;
    sent.push({ call, body });
    return failSave ? jsonResponse(500, errorBody('SERVER_ERROR', 'Try again later.')) : jsonResponse(200, profileBody(body as Record<string, unknown>));
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

async function open() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: 0 }, queries: { retryDelay: 0, gcTime: 0 } } });
  await render(
    <QueryClientProvider client={client}>
      <RegionCard />
    </QueryClientProvider>,
  );
  await screen.findByTestId('region-card');
}
const chosen = () => screen.getAllByTestId(/^region-.*(indian|maharashtrian)$/).filter((c) => c.props.accessibilityState?.selected ?? c.props.accessibilityState?.checked).map((c) => c.props.testID);

describe('Region on Profile', () => {
  it('an older region has nothing picked, and stays until the user picks one', async () => {
    await open(); // saved: pan_indian
    expect(chosen()).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('saves on tap and says the next plan uses it', async () => {
    await open();
    await fireEvent.press(screen.getByTestId('region-south_indian'));
    expect(await screen.findByTestId('region-saved')).toHaveTextContent('Saved. Your next plan will use it.');
    expect(sent).toEqual([{ call: 'PUT /profile/region', body: { region: 'south_indian' } }]);
    expect(chosen()).toEqual(['region-south_indian']);
    await fireEvent.press(screen.getByTestId('region-south_indian')); // already picked: nothing to save
    expect(sent).toHaveLength(1);
  });

  it('shows the error and goes back to the saved region', async () => {
    failSave = true;
    await open();
    await fireEvent.press(screen.getByTestId('region-north_indian'));
    expect(await screen.findByTestId('region-error')).toHaveTextContent('Try again later.');
    await waitFor(() => expect(chosen()).toEqual([]));
  });
});
