import { createHash } from 'node:crypto';
import { InstamartError } from './errors.js';
import type {
  CartLine,
  CheckoutResult,
  InstamartAddress,
  InstamartCart,
  InstamartCartItem,
  InstamartClient,
  InstamartProduct,
  PaymentOption,
  PaymentRef,
  PaymentStatus,
  TokenSet,
  UpdateCartResult,
} from './types.js';

// The only Instamart tools this app may call. Any other tool fails here before it leaves the server.
const ALLOWED_TOOLS = new Set(['get_addresses', 'search_products', 'get_cart', 'update_cart']);
// Ordering tools. Refused unless this client was made with checkoutEnabled (INSTAMART_CHECKOUT_ENABLED=true).
const ORDER_TOOLS = new Set([
  'get_payment_options',
  'get_orders',
  'checkout',
  'check_payment_status',
  'confirm_order',
]);

const REQUEST_TIMEOUT_MS = 15_000;
// Swiggy holds a payment check open for about 19 s, and an order may take a while.
const ORDER_TIMEOUT_MS = 40_000;
const PAYMENT_CHECK_TIMEOUT_MS = 25_000;
// Swiggy's advice: 500 ms, doubling, with jitter. 4 tries in all, at most 30 s for a user-facing call.
const RETRY_DELAYS_MS = [500, 1000, 2000];
const MAX_RETRY_AFTER_S = 30;

type Json = Record<string, unknown>;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const jitter = (ms: number) => ms + Math.floor(Math.random() * (ms / 2));
const num = (v: unknown): number => {
  const n = typeof v === 'string' ? Number(v.replace(/[^0-9.]/g, '')) : Number(v);
  return Number.isFinite(n) ? n : 0;
};
const numOrNull = (v: unknown): number | null =>
  v === undefined || v === null || v === '' ? null : num(v);
const str = (v: unknown): string =>
  typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v);
const arr = (v: unknown): Json[] =>
  Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Json[]) : [];

function toCartItem(raw: Json): InstamartCartItem {
  return {
    spinId: str(raw.spinId),
    skuId: str(raw.skuId),
    quantity: num(raw.quantity),
    itemName: str(raw.itemName),
    isInStockAndAvailable: raw.isInStockAndAvailable !== false,
    mrp: num(raw.mrp),
    discountedFinalPrice: num(raw.discountedFinalPrice ?? raw.mrp),
  };
}

// Bill lines that are the items themselves, not a fee.
const ITEM_TOTAL = /item.?total|cart.?total|sub.?total/i;

/** Fees from Swiggy's bill breakdown. Its shape is not documented: lines are read from objects or lists of { label, value }. */
export function toFees(bill: Json): InstamartCart['fees'] {
  const fees: InstamartCart['fees'] = [];
  const add = (key: string, entry: Json) => {
    const label = str(entry.label ?? entry.name ?? entry.title ?? key);
    const amount = entry.value ?? entry.amount;
    if (amount === undefined || amount === null || amount === '') return;
    if (ITEM_TOTAL.test(key) || ITEM_TOTAL.test(label)) return;
    fees.push({ label, amountInr: num(amount) });
  };
  for (const [key, value] of Object.entries(bill)) {
    if (key === 'toPay') continue;
    // A list: only each line's own label says whether it is the item total.
    if (Array.isArray(value)) arr(value).forEach((entry) => add('', entry));
    else if (value && typeof value === 'object') add(key, value as Json);
  }
  return fees;
}

export function toCart(data: Json): InstamartCart {
  const bill = (data.billBreakdown ?? {}) as Json;
  const toPay = (bill.toPay ?? {}) as Json;
  const warning = data.cartWarning as Json | undefined;
  return {
    items: arr(data.items).map(toCartItem),
    cartTotalInr: numOrNull(data.cartTotalAmount),
    toPayInr: numOrNull(toPay.value),
    fees: toFees(bill),
    unserviceableItems: arr(data.unserviceableItems).map(toCartItem),
    addressWarning: data.addressWarning ? str(data.addressWarning) : undefined,
    cartWarning: warning ? str(warning.message ?? warning) : undefined,
  };
}

function toProduct(raw: Json): InstamartProduct {
  return {
    productId: str(raw.productId),
    displayName: str(raw.displayName),
    brand: raw.brand ? str(raw.brand) : undefined,
    inStock: raw.inStock !== false,
    isAvail: raw.isAvail !== false,
    variations: arr(raw.variations).map((v) => {
      const price = (v.price ?? {}) as Json;
      return {
        spinId: str(v.spinId),
        skuId: str(v.skuId),
        quantityDescription: str(v.quantityDescription),
        displayName: str(v.displayName || raw.displayName),
        brandName: v.brandName ? str(v.brandName) : undefined,
        mrp: num(price.mrp),
        offerPrice: num(price.offerPrice ?? price.mrp),
        isInStockAndAvailable: v.isInStockAndAvailable !== false,
        vegClassifier: v.vegClassifier ? str(v.vegClassifier) : undefined,
        maxQuantity: v.maxQuantity === undefined ? undefined : num(v.maxQuantity),
      };
    }),
  };
}

/** The ways to pay that can work on a phone: UPI apps (or Swiggy's UPI page) and cash. Swiggy Money is left out. */
export function toPaymentOptions(data: Json): PaymentOption[] {
  const platforms = (data.platforms ?? {}) as { mobile?: Json; desktop?: Json };
  const usable = (methods: unknown) => arr(methods).filter((m) => m.enabled !== false && str(m.id));
  const options: PaymentOption[] = usable(platforms.mobile?.methods).map((m) => ({
    id: `app:${str(m.id)}`,
    label: str(m.displayName) || 'UPI app',
    kind: 'upi',
    intentApp: str(m.id),
  }));
  if (options.length === 0 && usable(platforms.desktop?.methods).length > 0)
    options.push({ id: 'upi', label: 'Any UPI app', kind: 'upi' });
  const cod = (data.cod ?? {}) as Json;
  if (cod.available === true) options.push({ id: 'cash', label: 'Cash on delivery', kind: 'cash' });
  return options;
}

/** Swiggy's answer to checkout. Anything unclear is "uncertain", because an order may exist. */
export function toCheckoutResult(data: Json, payment: PaymentOption): CheckoutResult {
  const totalInr = numOrNull(data.cartTotal);
  if (payment.kind === 'upi') {
    const payUrl = str(data.bridgeUrl);
    if (!str(data.paasId) || !str(data.orderId) || !payUrl.startsWith('https://'))
      throw new InstamartError('uncertain', 'Swiggy sent no payment link');
    return {
      state: 'awaiting_payment',
      orderId: str(data.orderId),
      paasId: str(data.paasId),
      payUrl,
      pollMs: num(data.pollingIntervalInMs),
      maxPollMs: num(data.maxTimeToPollForInMs),
      totalInr,
    };
  }
  const many = arr(data.orders);
  const placed = many.filter((o) => str(o.orderId) && !o.error).map((o) => str(o.orderId));
  const orderIds = many.length > 0 ? placed : [str(data.orderId)].filter(Boolean);
  if (orderIds.length === 0 || /fail|cancel|pending_payment/i.test(str(data.status)))
    throw new InstamartError('uncertain', 'Swiggy sent no order number');
  return {
    state: 'placed',
    orderIds,
    failedCount: many.length > 0 ? many.length - placed.length : 0,
    totalInr,
  };
}

export function toPaymentStatus(data: Json): PaymentStatus {
  const status = str(data.status).toLowerCase().replace(/_/g, '-');
  const state =
    status === 'cart-changed'
      ? 'cart_changed'
      : status === 'cancelled' || status === 'refund-initiated'
        ? 'cancelled'
        : data.isTerminalSuccess === true || status === 'success' || status === 'paid'
          ? 'paid'
          : data.isTerminalFailure === true || status === 'failed'
            ? 'failed'
            : 'pending';
  return { state, confirmed: state === 'paid' && data.confirmed === true };
}

/** A JSON-RPC answer: plain JSON, or the last "data:" line of an event stream. null when it cannot be read. */
export function parseRpcBody(text: string): Json | null {
  const trimmed = text.trim();
  const json = trimmed.startsWith('{')
    ? trimmed
    : trimmed
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim())
        .pop();
  if (!json) return null;
  try {
    const parsed: unknown = JSON.parse(json);
    return parsed && typeof parsed === 'object' ? (parsed as Json) : null;
  } catch {
    return null;
  }
}

/** Talks to the real Swiggy servers: OAuth at /auth, Instamart tools at /im (stateless JSON-RPC over HTTP). */
export class SwiggyInstamartClient implements InstamartClient {
  private readonly initialized = new Set<string>();

  constructor(
    private readonly baseUrl: string,
    private readonly checkoutEnabled = false,
  ) {}

  private url(path: string) {
    return new URL(path, this.baseUrl).toString();
  }

  /** One HTTP call with a time limit. Network failures and time-outs become "unavailable". */
  private async send(
    path: string,
    init: RequestInit,
    timeoutMs = REQUEST_TIMEOUT_MS,
  ): Promise<Response> {
    try {
      return await fetch(this.url(path), {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new InstamartError('unavailable', 'Swiggy could not be reached');
    }
  }

  /** OAuth endpoints take and return JSON. Errors are { error, error_description }. */
  private async auth(path: string, body: Json, what: string): Promise<Json> {
    const response = await this.send(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await response.json().catch(() => ({}))) as Json;
    if (response.ok) return data;
    if (response.status === 400 && data.error === 'invalid_grant')
      throw new InstamartError('reconnect', `${what} was refused by Swiggy`);
    if (response.status >= 500)
      throw new InstamartError(
        'unavailable',
        `${what} failed on Swiggy's side (${response.status})`,
      );
    throw new InstamartError(
      'rejected',
      `${what} was refused by Swiggy (${response.status} ${str(data.error)})`,
    );
  }

  async register(redirectUri: string): Promise<string> {
    const data = await this.auth(
      '/auth/register',
      {
        client_name: 'Eat2Goal',
        redirect_uris: [redirectUri],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
        scope: 'mcp:tools',
      },
      'Client registration',
    );
    const clientId = str(data.client_id);
    if (!clientId) throw new InstamartError('rejected', 'Swiggy returned no client id');
    return clientId;
  }

  authorizeUrl({
    clientId,
    redirectUri,
    state,
    codeChallenge,
  }: {
    clientId: string;
    redirectUri: string;
    state: string;
    codeChallenge: string;
  }): string {
    const url = new URL('/auth/authorize', this.baseUrl);
    url.search = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state,
      scope: 'mcp:tools',
    }).toString();
    return url.toString();
  }

  private toTokens(data: Json, what: string): TokenSet {
    const accessToken = str(data.access_token);
    const refreshToken = str(data.refresh_token);
    if (!accessToken || !refreshToken)
      throw new InstamartError('rejected', `${what}: Swiggy returned no tokens`);
    return { accessToken, refreshToken, expiresIn: num(data.expires_in) || 3600 };
  }

  async exchangeCode({
    clientId,
    redirectUri,
    code,
    codeVerifier,
  }: {
    clientId: string;
    redirectUri: string;
    code: string;
    codeVerifier: string;
  }): Promise<TokenSet> {
    const data = await this.auth(
      '/auth/token',
      {
        grant_type: 'authorization_code',
        client_id: clientId,
        code,
        code_verifier: codeVerifier,
        redirect_uri: redirectUri,
      },
      'Code exchange',
    );
    return this.toTokens(data, 'Code exchange');
  }

  async refresh({
    clientId,
    refreshToken,
  }: {
    clientId: string;
    refreshToken: string;
  }): Promise<TokenSet> {
    const data = await this.auth(
      '/auth/token',
      { grant_type: 'refresh_token', client_id: clientId, refresh_token: refreshToken },
      'Token refresh',
    );
    // OAuth lets a server leave out the refresh token when the old one stays good.
    return this.toTokens({ ...data, refresh_token: data.refresh_token ?? refreshToken }, 'Token refresh');
  }

  async logout(accessToken: string): Promise<void> {
    await this.send('/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    }).catch(() => undefined);
  }

  /** One JSON-RPC message to /im. HTTP and JSON-RPC errors become InstamartError. */
  private async rpc(
    accessToken: string,
    method: string,
    params: Json,
    notification = false,
    timeoutMs?: number,
  ): Promise<Json> {
    const message = notification
      ? { jsonrpc: '2.0', method, params }
      : { jsonrpc: '2.0', id: Date.now(), method, params };
    const request = {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify(message),
    };
    const response = await this.send('/im', request, timeoutMs);
    if (response.status === 401)
      throw new InstamartError('auth', 'Swiggy refused the access token');
    if (response.status === 419)
      throw new InstamartError('reconnect', 'The Swiggy session has ended');
    if (response.status === 429) {
      const wait = Math.min(
        num(response.headers.get('retry-after')) || MAX_RETRY_AFTER_S,
        MAX_RETRY_AFTER_S,
      );
      throw Object.assign(new InstamartError('unavailable', 'Swiggy asked us to slow down'), {
        retryAfterS: wait,
      });
    }
    if (response.status >= 500)
      throw new InstamartError('unavailable', `Swiggy is not answering (${response.status})`);
    if (notification) return {};
    const body = parseRpcBody(await response.text().catch(() => ''));
    // Swiggy's web layer blocks a request with a 403 web page. Asking again does not help, so it is not retried.
    if (!body && response.status === 403)
      throw Object.assign(new InstamartError('rejected', 'Swiggy refused the request (403)'), {
        blockedPage: true,
      });
    if (!body) throw new InstamartError('unavailable', 'Swiggy sent an answer we could not read');
    const error = body.error as Json | undefined;
    if (error) {
      const code = num(error.code);
      if (code === -32001) throw new InstamartError('auth', 'Swiggy refused the access token');
      if (code === -32000) throw new InstamartError('unavailable', 'Swiggy asked us to slow down');
      if (code === -32603) throw new InstamartError('unavailable', 'Swiggy had an internal error');
      throw new InstamartError('rejected', `Swiggy refused the request (${code})`);
    }
    if (!response.ok)
      throw new InstamartError('rejected', `Swiggy refused the request (${response.status})`);
    return (body.result ?? {}) as Json;
  }

  /** The MCP handshake, once per access token. Swiggy runs stateless, so this only has to happen once. */
  private async ensureInitialized(accessToken: string) {
    const key = createHash('sha256').update(accessToken).digest('hex');
    if (this.initialized.has(key)) return;
    await this.rpc(accessToken, 'initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'eat2goal-api', version: '0.0.0' },
    });
    await this.rpc(accessToken, 'notifications/initialized', {}, true);
    this.initialized.add(key);
  }

  /**
   * Calls one Instamart tool and returns its `data`. Reads, absolute cart updates and confirm_order are safe to
   * retry, Swiggy says: so time-outs, 5xx and 429 are tried again with back-off. `once` is for the others.
   */
  private async tool(
    accessToken: string,
    name: string,
    args: Json,
    { once = false, timeoutMs }: { once?: boolean; timeoutMs?: number } = {},
  ): Promise<Json> {
    const allowed = ALLOWED_TOOLS.has(name) || (this.checkoutEnabled && ORDER_TOOLS.has(name));
    if (!allowed) throw new Error(`The Instamart tool "${name}" is not allowed`);
    for (let attempt = 0; ; attempt++) {
      try {
        await this.ensureInitialized(accessToken);
        const result = await this.rpc(
          accessToken,
          'tools/call',
          { name, arguments: args },
          false,
          timeoutMs,
        );
        const content = arr(result.content).find((c) => c.type === 'text');
        const payload =
          (result.structuredContent as Json | undefined) ??
          (content ? parseRpcBody(str(content.text)) : {});
        if (!payload)
          throw new InstamartError(
            once ? 'uncertain' : 'rejected',
            `${name} sent an answer we could not read`,
          );
        if (result.isError === true || payload.success === false) {
          const error = (payload.error ?? {}) as Json;
          // The message is Swiggy's own short text (for example "Item out of stock"). It never holds tokens.
          throw new InstamartError(
            'rejected',
            str(error.message).slice(0, 200) || `${name} failed`,
          );
        }
        return ((payload.data ?? payload) as Json) ?? {};
      } catch (err) {
        const retryable = err instanceof InstamartError && err.kind === 'unavailable';
        if (once || !retryable || attempt >= RETRY_DELAYS_MS.length) throw err;
        const retryAfterS = (err as { retryAfterS?: number }).retryAfterS;
        await sleep(retryAfterS ? retryAfterS * 1000 : jitter(RETRY_DELAYS_MS[attempt]!));
      }
    }
  }

  async getAddresses(accessToken: string): Promise<InstamartAddress[]> {
    const data = await this.tool(accessToken, 'get_addresses', { page: 1, pageSize: 10 });
    return arr(data.addresses).map((a) => ({
      id: str(a.id),
      addressLine: str(a.addressLine),
      addressTag: a.addressTag ? str(a.addressTag) : undefined,
      addressCategory: a.addressCategory ? str(a.addressCategory) : undefined,
    }));
  }

  async searchProducts(
    accessToken: string,
    { query, addressId }: { query: string; addressId: string },
  ): Promise<InstamartProduct[]> {
    const data = await this.tool(accessToken, 'search_products', { query, addressId });
    return arr(data.products).map(toProduct);
  }

  async getCart(accessToken: string): Promise<InstamartCart> {
    return toCart(await this.tool(accessToken, 'get_cart', {}));
  }

  async updateCart(
    accessToken: string,
    { items, addressId }: { items: CartLine[]; addressId: string },
  ): Promise<UpdateCartResult> {
    const data = await this.tool(accessToken, 'update_cart', {
      items: items.map(({ spinId, skuId, quantity }) => ({ spinId, skuId, quantity })),
      selectedAddressId: addressId,
    });
    return {
      ...toCart(data),
      removedOutOfStockItems: arr(data.removedOutOfStockItems).map(toCartItem),
      reducedQuantityItems: arr(data.reducedQuantityItems).map((r) => ({
        spinId: str(r.spinId),
        itemName: str(r.itemName),
        requestedQuantity: num(r.requestedQuantity),
        cappedQuantity: num(r.cappedQuantity),
        reason: r.reason ? str(r.reason) : undefined,
      })),
    };
  }

  async getPaymentOptions(accessToken: string): Promise<PaymentOption[]> {
    return toPaymentOptions(await this.tool(accessToken, 'get_payment_options', {}));
  }

  async recentOrderIds(accessToken: string): Promise<string[]> {
    const data = await this.tool(accessToken, 'get_orders', { count: 20 });
    return arr(data.orders)
      .map((o) => str(o.orderId))
      .filter(Boolean);
  }

  async checkout(
    accessToken: string,
    { addressId, payment }: { addressId: string; payment: PaymentOption },
  ): Promise<CheckoutResult> {
    // The handshake first: if it fails, no order was sent, so it is an ordinary "unavailable".
    if (this.checkoutEnabled) await this.ensureInitialized(accessToken);
    const args: Json =
      payment.kind === 'cash'
        ? { addressId, paymentMethod: 'Cash' }
        : payment.intentApp
          ? { addressId, paymentMethod: 'UPI', intentApp: payment.intentApp }
          : { addressId, paymentMethod: 'UPI', generateUPIQR: true };
    try {
      const data = await this.tool(accessToken, 'checkout', args, {
        once: true,
        timeoutMs: ORDER_TIMEOUT_MS,
      });
      return toCheckoutResult(data, payment);
    } catch (err) {
      // A 403 web page is not an answer from the order service either: never call that "not placed".
      const noAnswer =
        err instanceof InstamartError &&
        (err.kind === 'unavailable' || (err as { blockedPage?: boolean }).blockedPage === true);
      if (noAnswer)
        throw new InstamartError('uncertain', 'Swiggy did not say if the order was placed');
      throw err;
    }
  }

  async checkPayment(
    accessToken: string,
    { orderId, paasId }: PaymentRef,
  ): Promise<PaymentStatus> {
    const args = { orderId, paasId };
    return toPaymentStatus(
      await this.tool(accessToken, 'check_payment_status', args, {
        once: true,
        timeoutMs: PAYMENT_CHECK_TIMEOUT_MS,
      }),
    );
  }

  async confirmOrder(
    accessToken: string,
    { orderId, paasId }: PaymentRef,
  ): Promise<'success' | 'failed' | 'pending'> {
    const data = await this.tool(accessToken, 'confirm_order', { orderId, paasId });
    const result = str(data.result).toLowerCase();
    return result === 'success' || result === 'failed' ? result : 'pending';
  }
}
