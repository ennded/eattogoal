import { afterEach, describe, expect, it, vi } from 'vitest';
import { InstamartError } from './errors.js';
import { parseRpcBody, SwiggyInstamartClient, toCart } from './swiggyClient.js';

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

  it('refused refresh token (invalid_grant) means reconnect', async () => {
    stubFetch(() => json({ error: 'invalid_grant' }, 400));
    await expect(
      new SwiggyInstamartClient('https://mcp.example.test').refresh({
        clientId: 'c',
        refreshToken: 'r',
      }),
    ).rejects.toMatchObject({ kind: 'reconnect' });
  });

  it('never calls checkout or any order tool: refused before anything is sent', async () => {
    const sent = stubFetch(() => json({}));
    const client = new SwiggyInstamartClient('https://mcp.example.test') as unknown as {
      tool: (t: string, n: string, a: object) => Promise<unknown>;
    };
    for (const name of ['checkout', 'place_order', 'clear_cart'])
      await expect(client.tool(TOKEN, name, {})).rejects.toThrow(/not allowed/);
    expect(sent).toHaveLength(0);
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
