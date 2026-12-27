import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';
import InstamartScreen from '../app/(app)/instamart/index';
import { useAuthStore } from '../src/stores/authStore';
import { useInstamartStore } from '../src/stores/instamartStore';
import { errorBody, jsonResponse, testUser } from '../test-utils/helpers';
import { BILL_ID, HOME, ORDER_ID, PREVIEW_ID, billBody, fillBody, orderBody, previewBody } from '../test-utils/instamartBody';
import { PLAN_ID, planBody } from '../test-utils/planBody';

// Made-up answers only: nothing here reaches Swiggy.
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]), useRouter: () => ({ back: mockBack, replace: jest.fn(), push: jest.fn(), canGoBack: () => true }) }));

type Answer = () => unknown;
const ok = (body: unknown): Answer => () => jsonResponse(200, body);
const apiError = (status: number, code: string, message: string): Answer => () => jsonResponse(status, errorBody(code, message));
const offline: Answer = () => {
  throw new TypeError('Network request failed');
};
const PAY_URL = 'https://mock.swiggy.test/pay/1';
const waiting = orderBody({ status: 'awaiting_payment', payment: 'upi', message: 'Finish the payment in your UPI app.' });

const originalFetch = globalThis.fetch;
/** Lists are used in order; the last answer repeats. */
function setApi({ checkoutEnabled = true, activeOrderId = null as string | null | (() => string | null), connected = true, bills = [ok(billBody())], orders = [ok(orderBody({ payUrl: null }))], checks = [ok(orderBody())] } = {}) {
  const sent: unknown[] = [];
  const used = { bills: 0, orders: 0, checks: 0 };
  const next = (list: Answer[], key: keyof typeof used) => list[Math.min(used[key]++, list.length - 1)]!();
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit) => {
    const call = `${init.method} ${url.split('/api/v1')[1]}`;
    switch (call) {
      case 'GET /instamart/status':
        return jsonResponse(200, { connected, connectedAt: null, checkoutEnabled, activeOrderId: typeof activeOrderId === 'function' ? activeOrderId() : activeOrderId });
      case 'GET /plans/current':
        return jsonResponse(200, planBody({ status: 'approved', approvedAt: '2026-12-07T05:00:00.000Z' }));
      case 'GET /instamart/addresses':
        return jsonResponse(200, { items: [HOME] });
      case `POST /instamart/plans/${PLAN_ID}/cart-preview`:
        return jsonResponse(201, previewBody());
      case `POST /instamart/cart-previews/${PREVIEW_ID}/fill`:
        return jsonResponse(200, fillBody());
      case `GET /instamart/cart-previews/${PREVIEW_ID}/bill`:
        return next(bills, 'bills');
      case `POST /instamart/cart-previews/${PREVIEW_ID}/order`:
        sent.push(JSON.parse(String(init.body)));
        return next(orders, 'orders');
      case `GET /instamart/orders/${ORDER_ID}`:
        return next(checks, 'checks');
      default:
        throw new Error(`Unexpected call: ${call}`);
    }
  }) as unknown as typeof fetch;
  return { sent, used };
}

let client: QueryClient;
async function renderFlow() {
  client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: 0 }, queries: { retryDelay: 0, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <InstamartScreen />
    </QueryClientProvider>,
  );
}
const settle = () => waitFor(() => expect(client.isFetching() + client.isMutating()).toBe(0));

async function toResult() {
  await renderFlow();
  await screen.findByTestId(`address-${HOME.id}`);
  await waitFor(() => expect(screen.getByTestId('instamart-check')).not.toBeDisabled());
  await fireEvent.press(screen.getByTestId('instamart-check'));
  await fireEvent.press(await screen.findByTestId('instamart-fill'));
  await fireEvent.press(screen.getByTestId('confirm-fill'));
  await screen.findByTestId('fill-result');
}
async function toBill() {
  await toResult();
  await fireEvent.press(screen.getByTestId('instamart-review'));
}
async function pickAndPlace(payment: string) {
  await fireEvent.press(await screen.findByTestId(`pay-${payment}`));
  await fireEvent.press(screen.getByTestId('place-order'));
}

let openUrl: jest.SpyInstance;
beforeEach(() => {
  jest.clearAllMocks();
  useInstamartStore.getState().reset();
  useAuthStore.setState({ status: 'signedIn', accessToken: 'access-1', user: testUser });
  openUrl = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  jest.restoreAllMocks();
});

describe('ordering in the app', () => {
  it('off: only Open Swiggy, no Review and pay', async () => {
    setApi({ checkoutEnabled: false });
    await toResult();
    expect(screen.getByTestId('instamart-pay')).toBeTruthy();
    expect(screen.queryByTestId('instamart-review')).toBeNull();
    await settle();
  });

  it('on: the connect screen says when it orders', async () => {
    setApi({ connected: false });
    await renderFlow();
    expect(await screen.findByText('We order only after you see the bill and choose how to pay')).toBeTruthy();
    expect(screen.queryByText('We never place an order or pay')).toBeNull();
  });

  it('shows the bill, orders only after a way to pay is picked, then shows the order', async () => {
    const api = setApi();
    await toBill();
    expect(await screen.findByText('Deliver to Home')).toBeTruthy();
    expect(screen.getByTestId('bill-items')).toHaveTextContent(/Test Atta × 2.*Delivery fee.*Amount to pay.*Rs 150/);
    expect(screen.getByText(/places a real order with Swiggy.*080-67466729/)).toBeTruthy();
    expect(screen.getByTestId('place-order')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('place-order'));
    expect(api.sent).toHaveLength(0);

    await fireEvent.press(screen.getByTestId('pay-cash'));
    expect(screen.getByTestId('place-order')).toHaveTextContent('Place order · Rs 150');
    await fireEvent.press(screen.getByTestId('place-order'));
    expect(await screen.findByTestId('order-placed')).toHaveTextContent(/TEST-1.*Rs 150.*Cash when it arrives/);
    expect(api.sent).toEqual([{ confirm: true, billId: BILL_ID, paymentId: 'cash' }]);
    expect(openUrl).not.toHaveBeenCalled();
    await settle();
    await fireEvent.press(screen.getByTestId('order-done'));
    expect(mockBack).toHaveBeenCalled();
  });

  it('UPI: opens the payment page, waits, then shows the order', async () => {
    let paid = false;
    setApi({ orders: [ok({ ...waiting, payUrl: PAY_URL })], checks: [() => jsonResponse(200, paid ? orderBody({ payment: 'upi' }) : waiting)] });
    await toBill();
    await pickAndPlace('app:gpay://upi/');
    expect(await screen.findByText('Waiting for your payment')).toBeTruthy();
    expect(openUrl.mock.calls).toEqual([[PAY_URL]]);
    await fireEvent.press(screen.getByTestId('order-pay-again'));
    expect(openUrl).toHaveBeenCalledTimes(2);
    paid = true;
    expect(await screen.findByTestId('order-placed')).toHaveTextContent(/Paid with UPI/);
    await settle();
  });

  it('the bill changed: nothing is ordered, the new bill is shown and the choice is cleared', async () => {
    const api = setApi({
      bills: [ok(billBody()), ok(billBody({ billId: 'b'.repeat(64), toPayInr: 170 }))],
      orders: [apiError(409, 'BILL_CHANGED', 'The bill changed. Nothing was ordered.')],
    });
    await toBill();
    await pickAndPlace('cash');
    expect(await screen.findByText('The bill changed. Nothing was ordered.')).toBeTruthy();
    expect(await screen.findByText('Rs 170')).toBeTruthy();
    expect(screen.getByTestId('place-order')).toBeDisabled();
    expect(api.sent).toHaveLength(1);
    await settle();
  });

  it('no answer after ordering: finds the open order instead of ordering again', async () => {
    let lost = false;
    const api = setApi({
      activeOrderId: () => (lost ? ORDER_ID : null),
      orders: [
        () => {
          lost = true;
          return offline();
        },
      ],
      checks: [ok(orderBody({ status: 'unknown', message: 'Check your orders in the Swiggy app.' })), ok(orderBody())],
    });
    await toBill();
    await pickAndPlace('cash');
    expect(await screen.findByText('We are not sure about this order')).toBeTruthy();
    expect(screen.queryByTestId('place-order')).toBeNull();
    await settle();
    await fireEvent.press(screen.getByTestId('order-check-again'));
    expect(await screen.findByTestId('order-placed')).toBeTruthy();
    expect(api.sent).toHaveLength(1);
    await settle();
  });

  it('no answer, but it was ordered: says already ordered, with no way to order again', async () => {
    setApi({ orders: [offline], bills: [ok(billBody()), apiError(409, 'ALREADY_ORDERED', 'You already ordered this cart.')] });
    await toBill();
    await pickAndPlace('cash');
    expect(await screen.findByText('Already ordered')).toBeTruthy();
    expect(screen.queryByTestId('place-order')).toBeNull();
    expect(screen.getByTestId('bill-open-swiggy')).toBeTruthy();
    await settle();
  });

  it('the meals changed after the cart was filled: no bill, and it asks to check prices again', async () => {
    setApi({ bills: [apiError(409, 'PREVIEW_OUTDATED', 'Your meals changed. Check the prices again.')] });
    await toBill();
    expect(await screen.findByText('Your meals changed')).toBeTruthy();
    expect(screen.queryByTestId('place-order')).toBeNull();
    expect(screen.getByTestId('bill-start-over')).toBeTruthy();
    await settle();
  });

  it('payment failed: says why and goes back to the bill', async () => {
    setApi({ orders: [ok({ ...waiting, payUrl: PAY_URL })], checks: [ok(orderBody({ status: 'failed', message: 'The payment did not go through.' }))] });
    await toBill();
    await pickAndPlace('app:gpay://upi/');
    expect(await screen.findByText('The payment did not go through.')).toBeTruthy();
    await settle();
    await fireEvent.press(screen.getByTestId('order-try-again'));
    expect(await screen.findByText('How do you want to pay?')).toBeTruthy();
    await settle();
  });

  it('opened again with an open order: goes on with it', async () => {
    let paid = false;
    setApi({ activeOrderId: ORDER_ID, checks: [() => jsonResponse(200, paid ? orderBody({ payment: 'upi' }) : waiting)] });
    await renderFlow();
    expect(await screen.findByText('Waiting for your payment')).toBeTruthy();
    expect(screen.queryByTestId('order-pay-again')).toBeNull();
    paid = true;
    expect(await screen.findByTestId('order-placed')).toBeTruthy();
    await settle();
  });

  it('a cart that cannot be ordered here says why and offers Swiggy', async () => {
    setApi({ bills: [ok(billBody({ blockedReason: "Swiggy's minimum order is Rs 99. Add more items.", payments: [] }))] });
    await toBill();
    expect(await screen.findByText("Swiggy's minimum order is Rs 99. Add more items.")).toBeTruthy();
    expect(screen.queryByTestId('place-order')).toBeNull();
    expect(screen.getByTestId('bill-open-swiggy')).toBeTruthy();
    await settle();
  });
});
