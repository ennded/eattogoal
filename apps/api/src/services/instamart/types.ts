// What this API needs from Swiggy's Instamart MCP server (https://mcp.swiggy.com/builders/docs/).
// Ordering is refused by the real client unless INSTAMART_CHECKOUT_ENABLED=true. The user pays in their UPI app, on
// Swiggy's page or in cash: no payment details ever pass through here.

export interface TokenSet {
  accessToken: string;
  refreshToken: string;
  /** Seconds until the access token expires. */
  expiresIn: number;
}

export interface InstamartAddress {
  id: string;
  addressLine: string;
  addressTag?: string;
  addressCategory?: string;
}

export interface InstamartVariation {
  spinId: string;
  skuId: string;
  /** The pack size as text, for example "1 kg" or "2 x 500 g". Swiggy has no separate unit field. */
  quantityDescription: string;
  displayName: string;
  brandName?: string;
  mrp: number;
  offerPrice: number;
  isInStockAndAvailable: boolean;
  /** Values are not documented. Missing or unknown counts as unknown. */
  vegClassifier?: string;
  maxQuantity?: number;
}

export interface InstamartProduct {
  productId: string;
  displayName: string;
  brand?: string;
  inStock: boolean;
  isAvail: boolean;
  variations: InstamartVariation[];
}

export interface CartLine {
  spinId: string;
  skuId: string;
  quantity: number;
}

export interface InstamartCartItem extends CartLine {
  itemName: string;
  isInStockAndAvailable: boolean;
  mrp: number;
  /** Swiggy's price for one unit. */
  discountedFinalPrice: number;
}

export interface InstamartCart {
  items: InstamartCartItem[];
  /** Swiggy's cart total, as a number of rupees. null when Swiggy did not send one. */
  cartTotalInr: number | null;
  toPayInr: number | null;
  /** Charges from Swiggy's bill breakdown (delivery, handling, discounts), not item prices. */
  fees: { label: string; amountInr: number }[];
  unserviceableItems: InstamartCartItem[];
  addressWarning?: string;
  cartWarning?: string;
}

export interface UpdateCartResult extends InstamartCart {
  removedOutOfStockItems: InstamartCartItem[];
  reducedQuantityItems: {
    spinId: string;
    itemName: string;
    requestedQuantity: number;
    cappedQuantity: number;
    reason?: string;
  }[];
}

/** A way to pay that Swiggy offers for the cart right now. */
export interface PaymentOption {
  /** Ours: "cash", "upi" (any app, on Swiggy's page) or "app:<Swiggy's id>". */
  id: string;
  label: string;
  kind: 'cash' | 'upi';
  /** Swiggy's id of the UPI app, sent back exactly as it came. */
  intentApp?: string;
}

export type CheckoutResult =
  | { state: 'placed'; orderIds: string[]; failedCount: number; totalInr: number | null }
  | {
      state: 'awaiting_payment';
      orderId: string;
      paasId: string;
      /** Swiggy's payment page. Given to the user, never stored. */
      payUrl: string;
      pollMs: number;
      maxPollMs: number;
      totalInr: number | null;
    };

export interface PaymentStatus {
  state: 'pending' | 'paid' | 'failed' | 'cancelled' | 'cart_changed';
  /** Swiggy has already placed the order: nothing more to do. */
  confirmed: boolean;
}

export interface PaymentRef {
  orderId: string;
  paasId: string;
}

export interface InstamartClient {
  /** Dynamic client registration (RFC 7591). Returns the client id. */
  register(redirectUri: string): Promise<string>;
  /** Swiggy's authorize page, where the user logs in with phone and OTP. */
  authorizeUrl(params: {
    clientId: string;
    redirectUri: string;
    state: string;
    codeChallenge: string;
  }): string;
  exchangeCode(params: {
    clientId: string;
    redirectUri: string;
    code: string;
    codeVerifier: string;
  }): Promise<TokenSet>;
  /** Refresh tokens rotate: the returned refresh token replaces the old one. */
  refresh(params: { clientId: string; refreshToken: string }): Promise<TokenSet>;
  /** Ends the Swiggy session. Best effort. */
  logout(accessToken: string): Promise<void>;
  getAddresses(accessToken: string): Promise<InstamartAddress[]>;
  /** Only product search words are sent. */
  searchProducts(
    accessToken: string,
    params: { query: string; addressId: string },
  ): Promise<InstamartProduct[]>;
  getCart(accessToken: string): Promise<InstamartCart>;
  /** REPLACES the whole cart with these lines. */
  updateCart(
    accessToken: string,
    params: { items: CartLine[]; addressId: string },
  ): Promise<UpdateCartResult>;
  getPaymentOptions(accessToken: string): Promise<PaymentOption[]>;
  /** Ids of the user's latest orders, to find out if an order was made when its answer was lost. */
  recentOrderIds(accessToken: string): Promise<string[]>;
  /** Places a REAL order for the current cart. Sent once, never repeated. A lost answer is "uncertain". */
  checkout(
    accessToken: string,
    params: { addressId: string; payment: PaymentOption },
  ): Promise<CheckoutResult>;
  checkPayment(accessToken: string, ref: PaymentRef): Promise<PaymentStatus>;
  /** Closes a UPI order. Safe to repeat for the same order. */
  confirmOrder(accessToken: string, ref: PaymentRef): Promise<'success' | 'failed' | 'pending'>;
}
