import { render, screen } from '@testing-library/react-native';
import SpikeScreen from '../app/spike';
import { fetchHealth } from '../src/lib/health';

const originalFetch = globalThis.fetch;

function mockFetch(impl: () => Promise<unknown>): jest.Mock {
  const fn = jest.fn(impl);
  globalThis.fetch = fn as unknown as typeof fetch;
  return fn;
}

beforeAll(() => {
  process.env.EXPO_PUBLIC_API_URL = 'http://10.0.2.2:4000';
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('SpikeScreen', () => {
  it('shows the shared value and the success text when /health answers ok', async () => {
    const fetchMock = mockFetch(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        status: 'ok',
        db: 'connected',
        version: '0.0.0',
        time: '2026-01-01T00:00:00.000Z',
      }),
    }));

    await render(<SpikeScreen />);

    expect(screen.getByText('Eat2Goal')).toBeTruthy();
    expect(screen.getByText(/Shared OK: goal = lose/)).toBeTruthy();
    expect(
      await screen.findByText('API connected: status ok, database connected, v0.0.0'),
    ).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      'http://10.0.2.2:4000/api/v1/health',
      expect.objectContaining({ signal: expect.anything() }),
    );
  });

  it('shows a loading message while /health has not answered yet', async () => {
    // Fake timers: the request timeout timer must not keep Jest alive after this test.
    jest.useFakeTimers();
    mockFetch(() => new Promise(() => undefined));

    await render(<SpikeScreen />);

    expect(screen.getByText(/Checking the API/)).toBeTruthy();
    jest.useRealTimers();
  });

  it('shows an error with a retry button when the API cannot be reached', async () => {
    mockFetch(async () => {
      throw new TypeError('Network request failed');
    });

    await render(<SpikeScreen />);

    expect(
      await screen.findByText(
        'API not reachable: Cannot reach the API at http://10.0.2.2:4000/api/v1/health',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Try again')).toBeTruthy();
  });
});

describe('fetchHealth timeout', () => {
  it('shows a friendly "no answer" message when the request is cancelled by the timeout', async () => {
    jest.useFakeTimers();
    // Expo's fetch rejects with "Fetch request has been canceled" (not an AbortError) when aborted.
    globalThis.fetch = jest.fn(
      (_url: unknown, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('Fetch request has been canceled')));
        }),
    ) as unknown as typeof fetch;

    const result = fetchHealth();
    const assertion = expect(result).rejects.toThrow(
      'No answer from http://10.0.2.2:4000/api/v1/health after 8 seconds',
    );
    await jest.advanceTimersByTimeAsync(8000);
    await assertion;
    jest.useRealTimers();
  });
});
