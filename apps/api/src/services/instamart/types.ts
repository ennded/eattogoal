// What this API needs from Swiggy's Instamart MCP server (https://mcp.swiggy.com/builders/docs/).
// There is deliberately no checkout, payment or order method: this app never places an order.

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
}
