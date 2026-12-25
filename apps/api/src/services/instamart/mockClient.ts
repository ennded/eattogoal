import { createHash, randomBytes } from 'node:crypto';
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

type Call = { name: string; args: Record<string, unknown> };
type Failure = 'auth' | 'reconnect' | 'unavailable' | 'uncertain' | 'rejected';

interface Account {
  addresses: InstamartAddress[];
  cart: InstamartCartItem[];
  orders: string[];
}

const challengeOf = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');

/**
 * A fake Swiggy for development and tests. Mock data only. Records every call, so tests can check what
 * was sent (for example that only search words reach Swiggy). Its orders are never real.
 * It refuses to be created when NODE_ENV is production.
 */
export class MockInstamartClient implements InstamartClient {
  readonly calls: Call[] = [];
  /** Products by search word, lower case. */
  readonly catalog = new Map<string, InstamartProduct[]>();
  /** Lines that update_cart removes as out of stock, or caps at a lower quantity. */
  readonly outOfStockOnUpdate = new Set<string>();
  readonly capOnUpdate = new Map<string, number>();
  /** Price changes applied when the cart is filled, by spinId. */
  readonly priceOnUpdate = new Map<string, number>();
  /** Products for any search word that is not in the catalog. */
  searchFallback?: (query: string) => InstamartProduct[];
  /** How long a search takes, to test how many run at once. */
  searchDelayMs = 0;
  /** The most searches that ran at the same time. */
  maxSearchesAtOnce = 0;
  private searchesNow = 0;
  /** Every variation a search returned, by spinId, so update_cart knows the product. */
  private readonly seen = new Map<string, InstamartProduct['variations'][number]>();
  /** Seconds an access token lasts. */
  expiresIn = 432_000;
  private readonly failures: { tool: string; failure: Failure; times: number }[] = [];
  private readonly codes = new Map<
    string,
    { challenge: string; account: string; redirectUri: string; clientId: string }
  >();
  private readonly accessTokens = new Map<string, string>();
  private readonly refreshTokens = new Map<string, string>();
  private readonly accounts = new Map<string, Account>();
  private clientCount = 0;

  constructor() {
    if (process.env.NODE_ENV === 'production')
      throw new Error('The mock Instamart client cannot be used in production');
  }

  /** The Swiggy account a test logs in with. */
  account(name: string): Account {
    let account = this.accounts.get(name);
    if (!account) {
      account = {
        addresses: [{ id: 'addr-home', addressLine: '12 Mock Street, Pune', addressTag: 'Home' }],
        cart: [],
        orders: [],
      };
      this.accounts.set(name, account);
    }
    return account;
  }

  /** Makes the next `times` calls of a tool (or 'refresh', 'exchange') fail. */
  failNext(tool: string, failure: Failure, times = 1) {
    this.failures.push({ tool, failure, times });
  }

  private maybeFail(tool: string) {
    const entry = this.failures.find((f) => f.tool === tool && f.times > 0);
    if (!entry) return;
    entry.times -= 1;
    throw new InstamartError(entry.failure, `Mock ${tool} failure`);
  }

  /** What Swiggy's login page does: the user logs in, and Swiggy sends a code to the redirect URI. */
  approve(
    authorizeUrl: string,
    account: string,
  ): { code: string; state: string; redirectUri: string } {
    const url = new URL(authorizeUrl);
    const code = `code-${randomBytes(8).toString('hex')}`;
    const redirectUri = url.searchParams.get('redirect_uri')!;
    this.codes.set(code, {
      challenge: url.searchParams.get('code_challenge')!,
      account,
      redirectUri,
      clientId: url.searchParams.get('client_id')!,
    });
    this.account(account);
    return { code, state: url.searchParams.get('state')!, redirectUri };
  }

  private issue(account: string): TokenSet {
    const accessToken = `mock-access-${randomBytes(12).toString('hex')}`;
    const refreshToken = `mock-refresh-${randomBytes(12).toString('hex')}`;
    this.accessTokens.set(accessToken, account);
    this.refreshTokens.set(refreshToken, account);
    return { accessToken, refreshToken, expiresIn: this.expiresIn };
  }

  private accountFor(accessToken: string): Account {
    const name = this.accessTokens.get(accessToken);
    if (!name) throw new InstamartError('auth', 'Mock: unknown access token');
    return this.account(name);
  }

  /** Ends every access token of an account, as when it expires on Swiggy's side. */
  expireAccessTokens() {
    this.accessTokens.clear();
  }

  async register(redirectUri: string): Promise<string> {
    this.calls.push({ name: 'register', args: { redirectUri } });
    this.clientCount += 1;
    return `mock-client-${this.clientCount}`;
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
    const url = new URL('https://mock.swiggy.test/auth/authorize');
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
    this.calls.push({ name: 'exchange', args: {} });
    this.maybeFail('exchange');
    const issued = this.codes.get(code);
    this.codes.delete(code); // single use
    if (
      !issued ||
      issued.clientId !== clientId ||
      issued.redirectUri !== redirectUri ||
      issued.challenge !== challengeOf(codeVerifier)
    ) {
      throw new InstamartError('rejected', 'Mock: bad code or verifier');
    }
    return this.issue(issued.account);
  }

  async refresh({ refreshToken }: { clientId: string; refreshToken: string }): Promise<TokenSet> {
    this.calls.push({ name: 'refresh', args: {} });
    this.maybeFail('refresh');
    const account = this.refreshTokens.get(refreshToken);
    // Rotation: an old refresh token works once only.
    this.refreshTokens.delete(refreshToken);
    if (!account) throw new InstamartError('reconnect', 'Mock: refresh token refused');
    return this.issue(account);
  }

  async logout(accessToken: string): Promise<void> {
    this.calls.push({ name: 'logout', args: {} });
    this.accessTokens.delete(accessToken);
  }

  async getAddresses(accessToken: string): Promise<InstamartAddress[]> {
    this.calls.push({ name: 'get_addresses', args: {} });
    this.maybeFail('get_addresses');
    return this.accountFor(accessToken).addresses;
  }

  async searchProducts(
    accessToken: string,
    { query, addressId }: { query: string; addressId: string },
  ): Promise<InstamartProduct[]> {
    this.calls.push({ name: 'search_products', args: { query, addressId } });
    this.accountFor(accessToken);
    this.searchesNow += 1;
    this.maxSearchesAtOnce = Math.max(this.maxSearchesAtOnce, this.searchesNow);
    try {
      if (this.searchDelayMs > 0)
        await new Promise((resolve) => setTimeout(resolve, this.searchDelayMs));
      this.maybeFail('search_products');
      const products = this.catalog.get(query.toLowerCase()) ?? this.searchFallback?.(query) ?? [];
      for (const p of products) for (const v of p.variations) this.seen.set(v.spinId, v);
      return products;
    } finally {
      this.searchesNow -= 1;
    }
  }

  /** Fees Swiggy adds to a cart that is not empty. Mock data. */
  fees = [{ label: 'Delivery fee', amountInr: 10 }];

  private cartOf(items: InstamartCartItem[]): InstamartCart {
    const total = items.reduce((sum, i) => sum + i.discountedFinalPrice * i.quantity, 0);
    const fees = items.length > 0 ? this.fees : [];
    return {
      items,
      cartTotalInr: total,
      toPayInr: total + fees.reduce((sum, f) => sum + f.amountInr, 0),
      fees,
      unserviceableItems: [],
    };
  }

  async getCart(accessToken: string): Promise<InstamartCart> {
    this.calls.push({ name: 'get_cart', args: {} });
    this.maybeFail('get_cart');
    return this.cartOf(this.accountFor(accessToken).cart);
  }

  async updateCart(
    accessToken: string,
    { items, addressId }: { items: CartLine[]; addressId: string },
  ): Promise<UpdateCartResult> {
    this.calls.push({ name: 'update_cart', args: { items, addressId } });
    const account = this.accountFor(accessToken);
    this.maybeFail('update_cart');
    if (items.length === 0)
      throw new InstamartError('rejected', 'Mock: update_cart needs at least one item');
    const removed: InstamartCartItem[] = [];
    const reduced: UpdateCartResult['reducedQuantityItems'] = [];
    const next: InstamartCartItem[] = [];
    for (const line of items) {
      const v = this.seen.get(line.spinId);
      const item: InstamartCartItem = {
        ...line,
        itemName: v?.displayName ?? line.spinId,
        isInStockAndAvailable: true,
        mrp: v?.mrp ?? 0,
        discountedFinalPrice: this.priceOnUpdate.get(line.spinId) ?? v?.offerPrice ?? 0,
      };
      if (this.outOfStockOnUpdate.has(line.spinId)) {
        removed.push(item);
        continue;
      }
      const cap = this.capOnUpdate.get(line.spinId);
      if (cap !== undefined && cap < line.quantity) {
        reduced.push({
          spinId: line.spinId,
          itemName: item.itemName,
          requestedQuantity: line.quantity,
          cappedQuantity: cap,
        });
        item.quantity = cap;
      }
      next.push(item);
    }
    // update_cart REPLACES the whole cart.
    account.cart = next;
    return { ...this.cartOf(next), removedOutOfStockItems: removed, reducedQuantityItems: reduced };
  }

  /** What the cart can be paid with. */
  payments: PaymentOption[] = [
    { id: 'app:gpay://upi/', label: 'Google Pay', kind: 'upi', intentApp: 'gpay://upi/' },
    { id: 'cash', label: 'Cash on delivery', kind: 'cash' },
  ];
  /** Answers of the next payment checks, in order. The last one repeats. */
  paymentStatuses: PaymentStatus[] = [{ state: 'paid', confirmed: true }];
  confirmResult: 'success' | 'failed' | 'pending' = 'success';
  /** The order is made, but its answer is lost. */
  loseCheckoutAnswer = false;
  private orderCount = 0;

  async getPaymentOptions(accessToken: string): Promise<PaymentOption[]> {
    this.calls.push({ name: 'get_payment_options', args: {} });
    this.accountFor(accessToken);
    this.maybeFail('get_payment_options');
    return this.payments;
  }

  async recentOrderIds(accessToken: string): Promise<string[]> {
    this.calls.push({ name: 'get_orders', args: {} });
    this.maybeFail('get_orders');
    return [...this.accountFor(accessToken).orders];
  }

  async checkout(
    accessToken: string,
    { addressId, payment }: { addressId: string; payment: PaymentOption },
  ): Promise<CheckoutResult> {
    this.calls.push({ name: 'checkout', args: { addressId, payment: payment.id } });
    const account = this.accountFor(accessToken);
    this.maybeFail('checkout');
    const orderId = `mock-order-${++this.orderCount}`;
    const totalInr = this.cartOf(account.cart).toPayInr;
    account.orders.unshift(orderId);
    if (payment.kind === 'cash') account.cart = [];
    if (this.loseCheckoutAnswer) throw new InstamartError('uncertain', 'Mock: answer lost');
    if (payment.kind === 'cash')
      return { state: 'placed', orderIds: [orderId], failedCount: 0, totalInr };
    return {
      state: 'awaiting_payment',
      orderId,
      paasId: `mock-paas-${this.orderCount}`,
      payUrl: `https://mock.swiggy.test/pay/${this.orderCount}`,
      pollMs: 3000,
      maxPollMs: 300_000,
      totalInr,
    };
  }

  async checkPayment(accessToken: string, ref: PaymentRef): Promise<PaymentStatus> {
    this.calls.push({ name: 'check_payment_status', args: { ...ref } });
    this.accountFor(accessToken);
    this.maybeFail('check_payment_status');
    return this.paymentStatuses.length > 1
      ? this.paymentStatuses.shift()!
      : this.paymentStatuses[0]!;
  }

  async confirmOrder(
    accessToken: string,
    ref: PaymentRef,
  ): Promise<'success' | 'failed' | 'pending'> {
    this.calls.push({ name: 'confirm_order', args: { ...ref } });
    this.accountFor(accessToken);
    this.maybeFail('confirm_order');
    return this.confirmResult;
  }
}
