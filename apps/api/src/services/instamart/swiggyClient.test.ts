import { afterEach, describe, expect, it, vi } from 'vitest';
import { InstamartError } from './errors.js';
import {
  parseRpcBody,
  SwiggyInstamartClient,
  toCart,
  toCheckoutResult,
  toPaymentOptions,
  toPaymentStatus,
} from './swiggyClient.js';

const TOKEN = 'secret-access-token-value';
type Sent = { url: string; headers: Record<string, string>; body: Record<string, unknown> };

function stubFetch(answer: (body: Record<string, unknown>) => Response) {
  const sent: Sent[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
    sent.push({ url, headers: init.headers as Record<string, string>, body });
    return answer(body);
  });
  return sent;
}
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const toolResult = (id: unknown, data: unknown) =>
  json({
    jsonrpc: '2.0',
    id,
    result: { content: [{ type: 'text', text: JSON.stringify({ success: true, data }) }] },
  });

const blockedPage = () =>
  new Response("<html><body>We'll be back shortly</body></html>", {
    status: 403,
    headers: { 'Content-Type': 'text/html' },
  });

afterEach(() => vi.unstubAllGlobals());

describe('SwiggyInstamartClient', () => {
  it('initializes once, then calls tools with JSON-RPC and the right headers', async () => {
    const sent = stubFetch((body) =>
      body.method === 'tools/call'
        ? toolResult(body.id, {
            products: [
              {
                productId: 'p1',
                displayName: 'Toor Dal',
                inStock: true,
                isAvail: true,
                variations: [
                  {
                    spinId: 's1',
                    skuId: 'k1',
                    quantityDescription: '1 kg',
                    price: { mrp: 150, offerPrice: 120 },
                    isInStockAndAvailable: true,
                  },
                ],
              },
            ],
          })
        : json({ jsonrpc: '2.0', id: body.id ?? null, result: {} }, body.id ? 200 : 202),
    );
    const client = new SwiggyInstamartClient('https://mcp.example.test');
    const products = await client.searchProducts(TOKEN, { query: 'Toor Dal', addressId: 'a1' });
    await client.searchProducts(TOKEN, { query: 'Rice', addressId: 'a1' });
    expect(products[0]!.variations[0]).toMatchObject({ spinId: 's1', offerPrice: 120, mrp: 150 });
    expect(sent.map((s) => s.body.method)).toEqual([
      'initialize',
      'notifications/initialized',
      'tools/call',
      'tools/call',
    ]);
    expect(sent[2]).toMatchObject({
      url: 'https://mcp.example.test/im',
      headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/json, text/event-stream' },
      body: {
        params: { name: 'search_products', arguments: { query: 'Toor Dal', addressId: 'a1' } },
      },
    });
  });

  it('a refused token is an auth error, and no error message holds the token', async () => {
    stubFetch(() => new Response('{"error":"bad"}', { status: 401 }));
    const err = await new SwiggyInstamartClient('https://mcp.example.test')
      .getCart(TOKEN)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(InstamartError);
    expect((err as InstamartError).kind).toBe('auth');
    expect(String((err as Error).message)).not.toContain(TOKEN);
  });

  it('a Swiggy error answer is "rejected" with its short message', async () => {
    stubFetch((body) =>
      body.method === 'tools/call'
        ? json({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              isError: true,
              content: [
                {
                  type: 'text',
                  text: '{"success":false,"error":{"message":"Address not serviceable"}}',
                },
              ],
            },
          })
        : json({ jsonrpc: '2.0', id: body.id ?? null, result: {} }),
    );
    await expect(
      new SwiggyInstamartClient('https://mcp.example.test').getAddresses(TOKEN),
    ).rejects.toMatchObject({ kind: 'rejected', message: 'Address not serviceable' });
  });

  it('a 403 web page is "rejected" with its status, and is sent only once', async () => {
    const sent = stubFetch(() => blockedPage());
    const client = new SwiggyInstamartClient('https://mcp.example.test');
    const err = await client.getAddresses(TOKEN).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(InstamartError);
    expect(err).toMatchObject({ kind: 'rejected', message: 'Swiggy refused the request (403)' });
    expect(sent).toHaveLength(1);
  });

  it('refused refresh token (invalid_grant) means reconnect', async () => {
    stubFetch(() => json({ error: 'invalid_grant' }, 400));
    await expect(
      new SwiggyInstamartClient('https://mcp.example.test').refresh({
        clientId: 'c',
        refreshToken: 'r',
      }),
    ).rejects.toMatchObject({ kind: 'reconnect' });
  });

  it('ordering off (the default): checkout and every payment tool are refused before anything is sent', async () => {
    const sent = stubFetch(() => json({}));
    const client = new SwiggyInstamartClient('https://mcp.example.test') as unknown as {
      tool: (t: string, n: string, a: object) => Promise<unknown>;
    };
    for (const name of [
      'checkout',
      'confirm_order',
      'check_payment_status',
      'get_payment_options',
      'get_orders',
      'place_order',
      'clear_cart',
    ])
      await expect(client.tool(TOKEN, name, {})).rejects.toThrow(/not allowed/);
    await expect(
      new SwiggyInstamartClient('https://mcp.example.test').checkout(TOKEN, {
        addressId: 'a1',
        payment: { id: 'cash', label: 'Cash', kind: 'cash' },
      }),
    ).rejects.toThrow(/not allowed/);
    expect(sent).toHaveLength(0);
  });

  describe('ordering on', () => {
    const cash = { id: 'cash', label: 'Cash', kind: 'cash' } as const;
    const gpay = { id: 'app:gpay://upi/', label: 'G', kind: 'upi', intentApp: 'gpay://upi/' } as const;
    const ordering = () => new SwiggyInstamartClient('https://mcp.example.test', true);
    const toolCalls = (sent: Sent[]) =>
      sent.filter((s) => s.body.method === 'tools/call').map((s) => s.body.params);

    it('other order tools stay refused', async () => {
      const sent = stubFetch(() => json({}));
      const client = ordering() as unknown as {
        tool: (t: string, n: string, a: object) => Promise<unknown>;
      };
      for (const name of ['place_order', 'clear_cart', 'create_address'])
        await expect(client.tool(TOKEN, name, {})).rejects.toThrow(/not allowed/);
      expect(sent).toHaveLength(0);
    });

    it('sends the chosen way to pay, and never confirmDuplicate', async () => {
      const sent = stubFetch((body) =>
        body.method === 'tools/call'
          ? toolResult(body.id, { orderId: 'o1', status: 'PLACED', cartTotal: 431 })
          : json({ jsonrpc: '2.0', id: body.id ?? null, result: {} }),
      );
      expect(await ordering().checkout(TOKEN, { addressId: 'a1', payment: cash })).toEqual({
        state: 'placed',
        orderIds: ['o1'],
        failedCount: 0,
        totalInr: 431,
      });
      await expect(
        ordering().checkout(TOKEN, { addressId: 'a1', payment: gpay }),
      ).rejects.toMatchObject({ kind: 'uncertain' }); // no payment link in this answer
      expect(toolCalls(sent)).toEqual([
        { name: 'checkout', arguments: { addressId: 'a1', paymentMethod: 'Cash' } },
        {
          name: 'checkout',
          arguments: { addressId: 'a1', paymentMethod: 'UPI', intentApp: 'gpay://upi/' },
        },
      ]);
    });

    it.each([
      ['a server error', () => json({}, 503)],
      ['too many requests', () => json({}, 429)],
      ['an unreadable answer', () => new Response('<html>')],
      [
        'an unreadable tool answer',
        (id: unknown) =>
          json({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: 'oops' }] } }),
      ],
    ])('checkout is sent once, never repeated, after %s', async (_name, answer) => {
      const sent = stubFetch((body) =>
        body.method === 'tools/call'
          ? answer(body.id)
          : json({ jsonrpc: '2.0', id: body.id ?? null, result: {} }),
      );
      await expect(
        ordering().checkout(TOKEN, { addressId: 'a1', payment: cash }),
      ).rejects.toMatchObject({ kind: 'uncertain' });
      expect(toolCalls(sent)).toHaveLength(1);
    });

    it('a 403 web page as the answer to an order is "uncertain", and the order is sent once', async () => {
      const sent = stubFetch((body) =>
        body.method === 'tools/call'
          ? blockedPage()
          : json({ jsonrpc: '2.0', id: body.id ?? null, result: {} }),
      );
      const client = new SwiggyInstamartClient('https://mcp.example.test', true);
      const payment = { id: 'cash', label: 'Cash on delivery', kind: 'cash' as const };
      await expect(client.checkout(TOKEN, { addressId: 'a1', payment })).rejects.toMatchObject({
        kind: 'uncertain',
      });
      expect(sent.filter((s) => s.body.method === 'tools/call')).toHaveLength(1);
    });

    it('reads the ways to pay: usable UPI apps and cash; the UPI page when there are no apps', () => {
      const cod = { available: true, id: 'cod', displayName: 'Cash' };
      expect(
        toPaymentOptions({
          platforms: {
            mobile: {
              methods: [
                { id: 'gpay://upi/', displayName: 'Google Pay' },
                { id: 'x', displayName: 'Off', enabled: false },
              ],
            },
            desktop: { methods: [{ id: 'PayWithQR' }] },
          },
          cod,
          swiggyMoney: { available: true, id: 'SwiggyPay' },
        }),
      ).toEqual([
        { id: 'app:gpay://upi/', label: 'Google Pay', kind: 'upi', intentApp: 'gpay://upi/' },
        { id: 'cash', label: 'Cash on delivery', kind: 'cash' },
      ]);
      expect(
        toPaymentOptions({ platforms: { desktop: { methods: [{ id: 'PayWithQR' }] } } }),
      ).toEqual([{ id: 'upi', label: 'Any UPI app', kind: 'upi' }]);
      expect(toPaymentOptions({ cod: { ...cod, available: false } })).toEqual([]);
    });

    it('reads checkout answers: only an https payment link; several stores', () => {
      const pending = { orderId: 'o', paasId: 'p', bridgeUrl: 'https://pay.example.test/x' };
      expect(toCheckoutResult(pending, gpay)).toMatchObject({
        state: 'awaiting_payment',
        payUrl: 'https://pay.example.test/x',
      });
      expect(() => toCheckoutResult({ ...pending, bridgeUrl: 'javascript:1' }, gpay)).toThrow();
      expect(
        toCheckoutResult({ orders: [{ orderId: 'a' }, { error: 'closed' }] }, cash),
      ).toMatchObject({ orderIds: ['a'], failedCount: 1 });
    });

    it.each([
      [{ status: 'success', confirmed: true }, 'paid', true],
      [{ status: 'PAID', isTerminalSuccess: true }, 'paid', false],
      [{ status: 'failed', isTerminalFailure: true }, 'failed', false],
      [{ status: 'cancelled', isTerminalFailure: true }, 'cancelled', false],
      [{ status: 'refund-initiated', isTerminalFailure: true }, 'cancelled', false],
      [{ status: 'cart_changed', isTerminalFailure: true }, 'cart_changed', false],
      [{ status: 'something new' }, 'pending', false],
    ])('payment answer %j is %s', (data, state, confirmed) => {
      expect(toPaymentStatus(data)).toEqual({ state, confirmed });
    });
  });

  it('reads fees from the bill breakdown, not the item total', () => {
    const cart = toCart({
      cartTotalAmount: '254',
      items: [],
      billBreakdown: {
        itemTotal: { label: 'Item Total', value: 254 },
        lineItems: [
          { label: 'Handling Fee', value: '5' },
          { label: 'Delivery Fee', value: 5 },
        ],
        toPay: { label: 'To Pay', value: 264 },
      },
    });
    expect(cart).toMatchObject({
      toPayInr: 264,
      fees: [
        { label: 'Handling Fee', amountInr: 5 },
        { label: 'Delivery Fee', amountInr: 5 },
      ],
    });
    expect(toCart({}).fees).toEqual([]);
  });

  it('reads plain JSON and event-stream answers', () => {
    expect(parseRpcBody('{"id":1}')).toEqual({ id: 1 });
    expect(parseRpcBody('event: message\ndata: {"id":2}\n\n')).toEqual({ id: 2 });
    expect(parseRpcBody('not json')).toBeNull();
  });
});
