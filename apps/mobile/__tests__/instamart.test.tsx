import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { Linking } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import InstamartScreen from '../app/(app)/instamart/index';
import { OLD_CART_TIP } from '../src/components/instamart/FillResultView';
import { resetInstamartLinks } from '../src/lib/instamartService';
import { useAuthStore } from '../src/stores/authStore';
import { useInstamartStore } from '../src/stores/instamartStore';
import { errorBody, jsonResponse, testUser } from '../test-utils/helpers';
import { ATTA, HOME, LINK_CODE, PANEER, PREVIEW_ID, QUINOA, SPINACH, WORK, fillBody, previewBody } from '../test-utils/instamartBody';
import { PLAN_ID, planBody } from '../test-utils/planBody';

const mockBack = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
  useRouter: () => ({ back: mockBack, replace: mockReplace, push: jest.fn(), canGoBack: () => true }),
}));

type Answer = () => unknown;
const apiError = (status: number, code: string, message = `API text for ${code}`): Answer => () => jsonResponse(status, errorBody(code, message));
const offline: Answer = () => {
  throw new TypeError('Network request failed');
};
const ok = (body: unknown): Answer => () => jsonResponse(200, body);

interface Answers {
  status?: Answer;
  plan?: Answer;
  addresses?: Answer;
  connect?: Answer;
  complete?: Answer;
  /** Is the address Swiggy sends the login back to reachable from this phone? */
  returnCheck?: Answer;
  /** Called once per preview request, in order. The last one repeats. */
  previews?: Answer[];
  /** Called once per fill request, in order. The last one repeats. */
  fills?: Answer[];
}

const originalFetch = globalThis.fetch;
function setApi(answers: Answers = {}) {
  const fills: { include: string[]; replaceCart: boolean; confirm: boolean }[] = [];
  let previewCount = 0;
  const fetchMock = jest.fn(async (url: string, init: RequestInit) => {
    const call = `${init.method} ${url.replace('http://10.0.2.2:4000/api/v1', '')}`;
    if (url === 'http://localhost:4000/api/v1/health') return (answers.returnCheck ?? ok({ status: 'ok' }))();
    if (call === 'GET /instamart/status') return (answers.status ?? ok({ connected: true, connectedAt: '2026-12-20T05:00:00.000Z' }))();
    if (call === 'GET /plans/current') return (answers.plan ?? ok(planBody({ status: 'approved', approvedAt: '2026-12-07T05:00:00.000Z' })))();
    if (call === 'GET /instamart/addresses') return (answers.addresses ?? ok({ items: [HOME, WORK] }))();
    if (call === 'POST /instamart/connect') return (answers.connect ?? ok({ authorizeUrl: 'https://mock.swiggy.test/auth/authorize?state=x' }))();
    if (call === 'POST /instamart/connect/complete') return (answers.complete ?? ok({ connected: true, connectedAt: '2026-12-24T05:00:00.000Z' }))();
    if (call === `POST /instamart/plans/${PLAN_ID}/cart-preview`) {
      const list = answers.previews ?? [() => jsonResponse(201, previewBody())];
      return list[Math.min(previewCount++, list.length - 1)]!();
    }
    if (call === `POST /instamart/cart-previews/${PREVIEW_ID}/fill`) {
      fills.push(JSON.parse(String(init.body)));
      const list = answers.fills ?? [ok(fillBody())];
      return list[Math.min(fills.length - 1, list.length - 1)]!();
    }
    throw new Error(`Unexpected call: ${call}`);
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return { fills, calls: () => fetchMock.mock.calls.map(([url, init]) => `${init.method} ${url.split('/api/v1')[1]}`) };
}

let lastClient: QueryClient | null = null;
async function renderFlow() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: 0 }, queries: { retryDelay: 0, gcTime: 0 } } });
  lastClient = client;
  const view = await render(
    <QueryClientProvider client={client}>
      <InstamartScreen />
    </QueryClientProvider>,
  );
  return { ...view, client };
}

async function settle() {
  await waitFor(() => expect((lastClient?.isFetching() ?? 0) + (lastClient?.isMutating() ?? 0)).toBe(0));
}

/** Address step to preview step, with Home picked. */
async function toPreview() {
  await fireEvent.press(await screen.findByTestId(`address-${HOME.id}`));
  await fireEvent.press(screen.getByTestId('instamart-check'));
  return screen.findByTestId('preview-summary');
}

beforeEach(() => {
  jest.clearAllMocks();
  resetInstamartLinks();
  useInstamartStore.getState().reset();
  useAuthStore.setState({ status: 'signedIn', accessToken: 'access-1', user: testUser });
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  jest.restoreAllMocks();
});

describe('Swiggy cart: before the flow', () => {
  it('shows a loader, then says the feature is off when the API has it disabled', async () => {
    setApi({ status: apiError(404, 'FEATURE_DISABLED') });
    await renderFlow();
    expect(screen.getByTestId('instamart-loading')).toBeTruthy();
    expect(await screen.findByText('Not available yet')).toBeTruthy();
  });

  it('asks to approve the plan first', async () => {
    setApi({ plan: ok(planBody()) });
    await renderFlow();
    expect(await screen.findByText('Approve your plan first')).toBeTruthy();
  });

  it('offline: says so and loads again with Try again', async () => {
    let down = true;
    setApi({ status: () => (down ? offline() : jsonResponse(200, { connected: false, connectedAt: null })) });
    await renderFlow();
    expect(await screen.findByText("Can't reach Eat2Goal")).toBeTruthy();
    down = false;
    await fireEvent.press(screen.getByTestId('instamart-retry'));
    expect(await screen.findByTestId('instamart-connect')).toBeTruthy();
  });
});

describe('Swiggy cart: connect', () => {
  it('says what comes next and what Eat2Goal does, before Swiggy opens', async () => {
    setApi({ status: () => jsonResponse(200, { connected: false, connectedAt: null }) });
    await renderFlow();

    expect(await screen.findByText(/Swiggy's own page opens and asks for your mobile number/)).toBeTruthy();
    expect(screen.getByText('We add items to your cart, only after you confirm')).toBeTruthy();
    expect(screen.getByText('We never place an order or pay')).toBeTruthy();
    expect(screen.getByText('We never see your Swiggy login code')).toBeTruthy();
    expect(screen.getByText(/only uses your saved addresses, product search and your cart/)).toBeTruthy();
    expect(screen.getByText('Continue to Swiggy')).toBeTruthy();
    expect(WebBrowser.openAuthSessionAsync).not.toHaveBeenCalled();
  });

  it('opens the Swiggy login in the in-app browser and links the code from the deep link', async () => {
    let connected = false;
    const api = setApi({ status: () => jsonResponse(200, { connected, connectedAt: connected ? '2026-12-24T05:00:00.000Z' : null }) });
    jest.mocked(WebBrowser.openAuthSessionAsync).mockImplementation(async () => {
      connected = true;
      return { type: 'success', url: `eat2goal://instamart/connected?code=${LINK_CODE}` };
    });
    await renderFlow();
    expect(await screen.findByText('Connect your Swiggy account')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('instamart-connect'));

    expect(await screen.findByTestId(`address-${HOME.id}`)).toBeTruthy();
    expect(WebBrowser.openAuthSessionAsync).toHaveBeenCalledWith('https://mock.swiggy.test/auth/authorize?state=x', 'eat2goal://instamart/connected', {
      toolbarColor: '#17734B',
    });
    expect(api.calls().filter((c) => c === 'POST /instamart/connect/complete')).toHaveLength(1);
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('success');
    await settle();
  });

  it('a cancelled login changes nothing; a refused one says why', async () => {
    setApi({ status: ok({ connected: false, connectedAt: null }) });
    await renderFlow();
    await fireEvent.press(await screen.findByTestId('instamart-connect'));
    await settle();
    expect(screen.queryByTestId('plan-notice')).toBeNull();

    jest.mocked(WebBrowser.openAuthSessionAsync).mockResolvedValueOnce({ type: 'success', url: 'eat2goal://instamart/connected?error=denied' });
    await fireEvent.press(screen.getByTestId('instamart-connect'));
    expect(await screen.findByText('Swiggy was not connected')).toBeTruthy();
    await settle();
  });

  it('Swiggy down while starting the login: shows it with Try again', async () => {
    setApi({ status: ok({ connected: false, connectedAt: null }), connect: apiError(503, 'INSTAMART_UNAVAILABLE', 'Swiggy is not answering right now.') });
    await renderFlow();
    await fireEvent.press(await screen.findByTestId('instamart-connect'));
    expect(await screen.findByText('Swiggy is not answering')).toBeTruthy();
    expect(screen.getByTestId('instamart-try-again')).toBeTruthy();
    await settle();
  });

  it('reconnect needed on the address list: goes back to Connect and says why', async () => {
    setApi({ addresses: apiError(409, 'INSTAMART_RECONNECT', 'Your Swiggy connection has ended. Connect Swiggy again.') });
    await renderFlow();
    expect(await screen.findByText('Swiggy login expired')).toBeTruthy();
    // The status is not refetched here (the API said the link ended), so Connect stays.
    expect(await screen.findByTestId('instamart-connect')).toBeTruthy();
  });
});

describe('Swiggy cart: no needless login', () => {
  const RETURN = 'http://localhost:4000/api/v1/instamart/callback';
  const swiggyLogin = `https://mock.swiggy.test/auth/authorize?state=x&redirect_uri=${encodeURIComponent(RETURN)}`;

  it('does not send the user to an OTP when Swiggy cannot come back to this phone', async () => {
    const api = setApi({ status: ok({ connected: false, connectedAt: null }), connect: ok({ authorizeUrl: swiggyLogin }), returnCheck: offline });
    await renderFlow();
    await fireEvent.press(await screen.findByTestId('instamart-connect'));
    expect(await screen.findByText("This phone can't finish the Swiggy login")).toBeTruthy();
    expect(WebBrowser.openAuthSessionAsync).not.toHaveBeenCalled();
    expect(api.calls()).toContain('POST /instamart/connect');
    await settle();
  });

  it('Expo Go: says to use the installed app, and starts no login', async () => {
    const api = setApi({ status: ok({ connected: false, connectedAt: null }) });
    const before = Constants.executionEnvironment;
    Object.defineProperty(Constants, 'executionEnvironment', { value: ExecutionEnvironment.StoreClient, configurable: true, writable: true });
    try {
      await renderFlow();
      await fireEvent.press(await screen.findByTestId('instamart-connect'));
      expect(await screen.findByText('Open the Eat2Goal app to connect')).toBeTruthy();
      expect(WebBrowser.openAuthSessionAsync).not.toHaveBeenCalled();
      expect(api.calls()).not.toContain('POST /instamart/connect');
    } finally {
      Object.defineProperty(Constants, 'executionEnvironment', { value: before, configurable: true, writable: true });
    }
  });

  it('opens the login when Swiggy can come back', async () => {
    setApi({ status: ok({ connected: false, connectedAt: null }), connect: ok({ authorizeUrl: swiggyLogin }) });
    await renderFlow();
    await fireEvent.press(await screen.findByTestId('instamart-connect'));
    await waitFor(() => expect(WebBrowser.openAuthSessionAsync).toHaveBeenCalledTimes(1));
    await settle();
  });

  it('an old "not connected" answer never shows Connect while the status is checked again', async () => {
    let answer: (value: unknown) => void = () => undefined;
    setApi({ status: () => new Promise((resolve) => (answer = resolve)) });
    const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
    lastClient = client;
    client.setQueryData(['instamart', testUser.id], { connected: false, connectedAt: null });
    await render(
      <QueryClientProvider client={client}>
        <InstamartScreen />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('instamart-connect')).toBeNull();
    await act(async () => answer(jsonResponse(200, { connected: true, connectedAt: '2026-12-20T05:00:00.000Z' })));
    expect(await screen.findByTestId(`address-${HOME.id}`)).toBeTruthy();
    client.clear();
  });

  it('a second visit goes straight to the address, with no login', async () => {
    setApi();
    const first = await renderFlow();
    await screen.findByTestId(`address-${HOME.id}`);
    await first.unmount();
    await renderFlow();
    expect(await screen.findByTestId(`address-${HOME.id}`)).toBeTruthy();
    expect(WebBrowser.openAuthSessionAsync).not.toHaveBeenCalled();
  });

  it('a network error while filling is not "login expired" and keeps the cart step', async () => {
    setApi({ fills: [offline] });
    await renderFlow();
    await toPreview();
    await fireEvent.press(screen.getByTestId('instamart-fill'));
    await fireEvent.press(screen.getByTestId('confirm-fill'));
    expect(await screen.findByText("Can't reach Eat2Goal")).toBeTruthy();
    expect(screen.queryByText('Swiggy login expired')).toBeNull();
    expect(screen.queryByTestId('instamart-connect')).toBeNull();
    expect(screen.getByTestId('preview-summary')).toBeTruthy();
  });

  it('login expired while filling: says so, then goes back to the same cart step', async () => {
    let connected = true;
    setApi({
      status: () => jsonResponse(200, { connected, connectedAt: connected ? '2026-12-24T05:00:00.000Z' : null }),
      fills: [
        () => {
          connected = false;
          return jsonResponse(409, errorBody('INSTAMART_RECONNECT', 'Your Swiggy login has expired. Connect Swiggy again to go on.'));
        },
      ],
    });
    jest.mocked(WebBrowser.openAuthSessionAsync).mockImplementationOnce(async () => {
      connected = true;
      return { type: 'success', url: `eat2goal://instamart/connected?code=${LINK_CODE}` };
    });
    await renderFlow();
    await toPreview();
    await fireEvent.press(screen.getByTestId(`line-${PANEER}`));
    await fireEvent.press(screen.getByTestId('instamart-fill'));
    await fireEvent.press(screen.getByTestId('confirm-fill'));
    expect(await screen.findByText('Swiggy login expired')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('instamart-connect'));

    expect(await screen.findByTestId('preview-summary')).toBeTruthy();
    expect(screen.getByTestId(`line-${PANEER}`)).toHaveProp('accessibilityState', expect.objectContaining({ checked: true }));
    await settle();
  });

  it('after a login with another Swiggy account, asks for the address again', async () => {
    let connected = true;
    let other = false;
    setApi({
      status: () => jsonResponse(200, { connected, connectedAt: null }),
      addresses: () => jsonResponse(200, { items: other ? [WORK] : [HOME, WORK] }),
      fills: [
        () => {
          connected = false;
          return jsonResponse(409, errorBody('INSTAMART_RECONNECT', 'Expired.'));
        },
      ],
    });
    jest.mocked(WebBrowser.openAuthSessionAsync).mockImplementationOnce(async () => {
      connected = true;
      other = true;
      return { type: 'success', url: `eat2goal://instamart/connected?code=${LINK_CODE}` };
    });
    await renderFlow();
    await toPreview();
    await fireEvent.press(screen.getByTestId('instamart-fill'));
    await fireEvent.press(screen.getByTestId('confirm-fill'));
    await fireEvent.press(await screen.findByTestId('instamart-connect'));
    expect(await screen.findByTestId(`address-${WORK.id}`)).toBeTruthy();
    expect(screen.queryByTestId('preview-summary')).toBeNull();
    await settle();
  });
});

describe('Swiggy cart: address and preview', () => {
  it('picks the only address by itself', async () => {
    setApi({ addresses: ok({ items: [HOME] }) });
    await renderFlow();
    await screen.findByTestId(`address-${HOME.id}`);
    await waitFor(() => expect(screen.getByTestId('instamart-check')).not.toBeDisabled());
  });

  it('Check prices waits for an address, then shows every status, note and count', async () => {
    setApi();
    await renderFlow();
    await screen.findByTestId(`address-${WORK.id}`);
    expect(screen.getByTestId('instamart-check')).toBeDisabled();
    await toPreview();

    expect(screen.getByTestId('preview-total')).toHaveTextContent('Rs 120');
    expect(screen.getByText('1 to add · 1 to check · 1 not found · 1 not checked')).toBeTruthy();
    // "Please check" starts unticked, with its reason.
    const paneer = screen.getByTestId(`line-${PANEER}`);
    expect(paneer).toHaveProp('accessibilityState', expect.objectContaining({ checked: false }));
    expect(within(paneer).getByText('The pack is a different kind of paneer (malai). Check it is right.')).toBeTruthy();
    expect(within(screen.getByTestId(`line-${ATTA}`)).getByText('Will be added')).toBeTruthy();
    expect(within(screen.getByTestId(`line-${QUINOA}`)).getByText('Not found on Instamart near this address.')).toBeTruthy();
    expect(within(screen.getByTestId(`line-${SPINACH}`)).getByText("Couldn't check")).toBeTruthy();
    expect(screen.getByTestId('instamart-fill')).toHaveTextContent('Fill cart with 1 item');
  });

  it('a piece item says it is enough, what is extra, and that the weight is an estimate', async () => {
    const body = previewBody();
    const banana = {
      ...body.lines[0]!,
      name: 'Banana',
      toBuyGrams: 120,
      choice: {
        spinId: 's9', skuId: 'k9', productName: 'Baby Banana', packLabel: '4 Pieces', packGrams: 240, count: 1, unitPriceInr: 25, totalInr: 25,
        totalGrams: 240, extraGrams: 120, approxWeight: true, smallVariety: true, useWithinDays: 4,
      },
    };
    setApi({ previews: [() => jsonResponse(201, previewBody({ lines: [banana, ...body.lines.slice(1)] }))] });
    await renderFlow();
    await toPreview();
    const row = within(screen.getByTestId(`line-${ATTA}`));
    expect(row.getByText('Baby Banana · 4 Pieces')).toBeTruthy();
    expect(row.getByText('Enough: about 240 g. You need 120 g')).toBeTruthy();
    expect(row.getByText('About 120 g extra. Use it within 4 days')).toBeTruthy();
    expect(row.getByText('Small variety')).toBeTruthy();
    expect(screen.getByText(/weights are estimates/)).toBeTruthy();
  });

  it('shows the minimum order warning', async () => {
    setApi({ previews: [() => jsonResponse(201, previewBody({ belowMinimum: true }))] });
    await renderFlow();
    await toPreview();
    expect(screen.getByTestId('preview-minimum')).toHaveTextContent(/Below Swiggy's minimum order of Rs 99\./);
  });

  it('ticking a "please check" item adds it to the total and to the fill', async () => {
    const api = setApi();
    await renderFlow();
    await toPreview();
    await fireEvent.press(screen.getByTestId(`line-${PANEER}`));
    expect(screen.getByTestId('preview-total')).toHaveTextContent('Rs 301');
    expect(screen.getByTestId('instamart-fill')).toHaveTextContent('Fill cart with 2 items');

    await fireEvent.press(screen.getByTestId('instamart-fill'));
    await fireEvent.press(within(screen.getByTestId('confirm-sheet')).getByTestId('confirm-fill'));
    await screen.findByTestId('fill-result');
    expect(api.fills).toEqual([{ confirm: true, include: [PANEER], replaceCart: false }]);
  });

  it('offline while checking prices: says so, and Try again checks once more', async () => {
    const api = setApi({ previews: [offline, () => jsonResponse(201, previewBody())] });
    await renderFlow();
    await fireEvent.press(await screen.findByTestId(`address-${HOME.id}`));
    await fireEvent.press(screen.getByTestId('instamart-check'));
    expect(await screen.findByText("Can't reach Eat2Goal")).toBeTruthy();
    await fireEvent.press(screen.getByTestId('instamart-try-again'));
    expect(await screen.findByTestId('preview-summary')).toBeTruthy();
    expect(api.calls().filter((c) => c.includes('cart-preview'))).toHaveLength(2);
  });

  it('an expired preview cannot be filled: Check prices again makes a new one', async () => {
    const api = setApi({
      previews: [() => jsonResponse(201, previewBody({ expiresAt: new Date(Date.now() - 1000).toISOString() })), () => jsonResponse(201, previewBody())],
    });
    await renderFlow();
    await toPreview();
    expect(await screen.findByText('This preview has expired. Check prices again before filling your cart.')).toBeTruthy();
    expect(screen.queryByTestId('instamart-fill')).toBeNull();
    await fireEvent.press(screen.getByTestId('instamart-recheck'));
    expect(await screen.findByTestId('instamart-fill')).toBeTruthy();
    expect(screen.getByText(/^Price check valid until .+\. Swiggy can change prices\./)).toBeTruthy();
    expect(api.fills).toHaveLength(0);
  });

  it('the meals changed after the preview: nothing is filled, and it asks to check prices again', async () => {
    setApi({ fills: [apiError(409, 'PREVIEW_OUTDATED', 'Your meals changed. Check the prices again.')] });
    await renderFlow();
    await toPreview();
    await fireEvent.press(screen.getByTestId('instamart-fill'));
    await fireEvent.press(screen.getByTestId('confirm-fill'));
    expect(await screen.findByTestId('instamart-recheck')).toBeTruthy();
    expect(screen.queryByTestId('fill-result')).toBeNull();
  });

  it('the server says expired at fill time: no result, asks to check prices again', async () => {
    setApi({ fills: [apiError(410, 'PREVIEW_EXPIRED', 'This preview has expired. Make a new one, prices may have changed.')] });
    await renderFlow();
    await toPreview();
    await fireEvent.press(screen.getByTestId('instamart-fill'));
    await fireEvent.press(screen.getByTestId('confirm-fill'));
    expect(await screen.findByTestId('instamart-recheck')).toBeTruthy();
    expect(screen.queryByTestId('fill-result')).toBeNull();
  });
});

describe('Swiggy cart: fill', () => {
  it('a double tap on confirm fills once', async () => {
    let release: () => void = () => undefined;
    const api = setApi({ fills: [() => new Promise((resolve) => (release = () => resolve(jsonResponse(200, fillBody()))))] });
    await renderFlow();
    await toPreview();
    await fireEvent.press(screen.getByTestId('instamart-fill'));
    const confirm = screen.getByTestId('confirm-fill');
    await fireEvent.press(confirm);
    await fireEvent.press(confirm);
    await act(async () => release());
    await screen.findByTestId('fill-result');
    expect(api.fills).toHaveLength(1);
  });

  it('leaving during a fill drops its answer, so the next visit starts fresh', async () => {
    let release: () => void = () => undefined;
    setApi({ fills: [() => new Promise((resolve) => (release = () => resolve(jsonResponse(200, fillBody()))))] });
    const view = await renderFlow();
    await toPreview();
    await fireEvent.press(screen.getByTestId('instamart-fill'));
    await fireEvent.press(screen.getByTestId('confirm-fill'));
    await view.unmount();
    await act(async () => release());
    await settle();
    expect(useInstamartStore.getState()).toMatchObject({ preview: null, result: null });
  });

  it('a cart with items asks again; only "Replace cart" sends replaceCart', async () => {
    const notEmpty = apiError(409, 'CART_NOT_EMPTY', 'Your Swiggy cart already has 3 items. Filling replaces the whole cart. Confirm again to replace it.');
    const api = setApi({ fills: [notEmpty, notEmpty, ok(fillBody())] });
    await renderFlow();
    await toPreview();
    await fireEvent.press(screen.getByTestId('instamart-fill'));
    await fireEvent.press(screen.getByTestId('confirm-fill'));
    const sheet = await screen.findByTestId('replace-sheet');
    expect(within(sheet).getByText('Your Swiggy cart already has 3 items. Filling replaces the whole cart. Confirm again to replace it.')).toBeTruthy();

    // Keep my cart: nothing is sent.
    await fireEvent.press(within(sheet).getByTestId('replace-cancel'));
    expect(screen.queryByTestId('replace-sheet')).toBeNull();
    expect(api.fills).toHaveLength(1);

    await fireEvent.press(screen.getByTestId('instamart-fill'));
    await fireEvent.press(screen.getByTestId('confirm-fill'));
    await fireEvent.press(await screen.findByTestId('confirm-replace'));
    await screen.findByTestId('fill-result');
    expect(api.fills.map((f) => f.replaceCart)).toEqual([false, false, true]);
  });

  it('Swiggy down while filling: says so, Try again fills', async () => {
    const api = setApi({ fills: [apiError(503, 'INSTAMART_UNAVAILABLE', 'Swiggy is not answering right now.'), ok(fillBody())] });
    await renderFlow();
    await toPreview();
    await fireEvent.press(screen.getByTestId('instamart-fill'));
    await fireEvent.press(screen.getByTestId('confirm-fill'));
    expect(await screen.findByText('Swiggy is not answering')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('instamart-try-again'));
    await screen.findByTestId('fill-result');
    expect(api.fills).toHaveLength(2);
  });

  it('a retry after a cut-off fill that already worked shows Open Swiggy, not a second fill', async () => {
    setApi({ fills: [apiError(409, 'ALREADY_FILLED', 'Your cart was already filled from this preview.')] });
    await renderFlow();
    await toPreview();
    await fireEvent.press(screen.getByTestId('instamart-fill'));
    await fireEvent.press(screen.getByTestId('confirm-fill'));
    expect(await screen.findByText('Your cart is already filled')).toBeTruthy();
    expect(screen.getByTestId('instamart-open-filled')).toBeTruthy();
  });
});

describe('Swiggy cart: result', () => {
  it('shows what was added, the fees, the amount to pay and the old cart tip', async () => {
    setApi();
    await renderFlow();
    await toPreview();
    await fireEvent.press(screen.getByTestId('instamart-fill'));
    await fireEvent.press(screen.getByTestId('confirm-fill'));
    await screen.findByTestId('fill-result');

    expect(screen.getByText('Your Swiggy cart is ready')).toBeTruthy();
    const bill = within(screen.getByTestId('result-bill'));
    expect(bill.getByText('Delivery fee')).toBeTruthy();
    expect(bill.getByText('Rs 25')).toBeTruthy();
    expect(screen.getByTestId('result-to-pay')).toHaveTextContent(/Rs 150/);
    expect(within(screen.getByTestId('result-added')).getByText('Test Atta')).toBeTruthy();
    expect(within(screen.getByTestId('result-missing')).getByText('You left it unticked')).toBeTruthy();
    expect(screen.getByTestId('old-cart-tip')).toHaveTextContent(OLD_CART_TIP);
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('success');
  });

  it('shows removed and fewer items, price changes and Swiggy warnings', async () => {
    setApi({
      fills: [
        ok(
          fillBody({
            removed: [{ name: 'Paneer', reason: 'Out of stock' }],
            reduced: [{ name: 'Whole wheat atta', requested: 2, added: 1 }],
            priceChanges: [{ name: 'Whole wheat atta', previewUnitInr: 60, swiggyUnitInr: 64.5 }],
            priceChanged: true,
            toPayInr: null,
            warnings: ['Some items are not delivered to this address.'],
          }),
        ),
      ],
    });
    await renderFlow();
    await toPreview();
    await fireEvent.press(screen.getByTestId('instamart-fill'));
    await fireEvent.press(screen.getByTestId('confirm-fill'));
    await screen.findByTestId('fill-result');

    expect(screen.getByText('Cart filled, with a few changes')).toBeTruthy();
    expect(within(screen.getByTestId('result-missing')).getByText('Out of stock')).toBeTruthy();
    expect(within(screen.getByTestId('result-missing')).getByText('1 of 2 added')).toBeTruthy();
    expect(screen.getByTestId('result-price-changes')).toHaveTextContent(/Rs 60 → Rs 64\.5 each/);
    expect(screen.getByTestId('result-to-pay')).toHaveTextContent(/See Swiggy/);
    expect(screen.getByTestId('result-warning')).toHaveTextContent('Some items are not delivered to this address.');
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('warning');
  });

  it('Open Swiggy to pay opens the app when it is installed', async () => {
    setApi();
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await renderFlow();
    await toPreview();
    await fireEvent.press(screen.getByTestId('instamart-fill'));
    await fireEvent.press(screen.getByTestId('confirm-fill'));
    await fireEvent.press(await screen.findByTestId('instamart-pay'));
    await waitFor(() => expect(open.mock.calls).toEqual([['swiggy://instamart']]));
    expect(screen.queryByTestId('website-sheet')).toBeNull();
  });

  it('no Swiggy app: says the website may ask for a login before opening it; Fill again goes back to the address', async () => {
    setApi();
    const open = jest.spyOn(Linking, 'openURL').mockRejectedValueOnce(new Error('no app')).mockResolvedValueOnce(undefined);
    await renderFlow();
    await toPreview();
    await fireEvent.press(screen.getByTestId('instamart-fill'));
    await fireEvent.press(screen.getByTestId('confirm-fill'));
    await fireEvent.press(await screen.findByTestId('instamart-pay'));
    expect(await screen.findByText(/The website may ask you to log in with an OTP/)).toBeTruthy();
    expect(open).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('website-open'));
    await waitFor(() => expect(open).toHaveBeenCalledTimes(2));
    expect(open.mock.calls.map(([u]) => u)).toEqual(['swiggy://instamart', 'https://www.swiggy.com/instamart']);

    await fireEvent.press(screen.getByTestId('instamart-fill-again'));
    expect(await screen.findByTestId(`address-${HOME.id}`)).toBeTruthy();
    await settle();
  });

  it('says so when Swiggy cannot be opened', async () => {
    setApi();
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no app'));
    await renderFlow();
    await toPreview();
    await fireEvent.press(screen.getByTestId('instamart-fill'));
    await fireEvent.press(screen.getByTestId('confirm-fill'));
    await fireEvent.press(await screen.findByTestId('instamart-pay'));
    await fireEvent.press(await screen.findByTestId('website-open'));
    expect(await screen.findByTestId('toast')).toHaveTextContent('Could not open Swiggy. Open the Swiggy app yourself to pay.');
  });
});
