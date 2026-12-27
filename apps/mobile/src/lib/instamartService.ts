// Swiggy Instamart cart fill (API: /instamart). Every number shown comes from the API; the app only adds them up.
// The user checks the cart and pays in the Swiggy app. Only when the API allows it (checkoutEnabled), they can order
// here after they see the bill. Paying is always in their UPI app, on Swiggy's page or in cash.

import { Linking } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as WebBrowser from 'expo-web-browser';
import { z } from 'zod';
import { colors } from '../theme/tokens';
import { API_BASE_PATH, HEALTH_TIMEOUT_MS } from '../config';
import { ApiError, NetworkError, apiRequest, noContent, waitProblem } from './api';
import { formatGrams } from './groceryService';

/** Where the API's Swiggy callback sends the browser back to (INSTAMART_APP_DEEP_LINK on the API). */
export const CONNECT_RETURN_URL = 'eat2goal://instamart/connected';
/** Opens the Swiggy app, and fails when it is not installed. */
export const SWIGGY_APP_URL = 'swiggy://instamart';
export const SWIGGY_WEB_URL = 'https://www.swiggy.com/instamart';

// ---------------------------------------------------------------------------------------------
// Answers
// ---------------------------------------------------------------------------------------------

const statusSchema = z.object({
  connected: z.boolean(),
  connectedAt: z.string().nullable(),
  /** The API lets users order from the app. Missing: no. */
  checkoutEnabled: z.boolean().optional(),
  /** An order that is still open, for example waiting for a UPI payment. */
  activeOrderId: z.string().nullable().optional(),
});
export type InstamartStatus = z.infer<typeof statusSchema>;

const connectSchema = z.object({ authorizeUrl: z.string().url() });
const completeSchema = z.object({ connected: z.literal(true), connectedAt: z.string() });

const addressSchema = z.object({ id: z.string().min(1), label: z.string(), addressLine: z.string() });
const addressesSchema = z.object({ items: z.array(addressSchema) });
export type InstamartAddress = z.infer<typeof addressSchema>;

const money = z.number().finite();
const choiceSchema = z.object({
  productId: z.string().optional(),
  spinId: z.string(),
  skuId: z.string(),
  productName: z.string().optional(),
  brand: z.string().optional(),
  packLabel: z.string().optional(),
  packGrams: z.number().optional(),
  count: z.number().int().positive(),
  unitPriceInr: money.optional(),
  totalInr: money.optional(),
  /** Missing: Swiggy shows no weight and we have no estimate. */
  totalGrams: z.number().optional(),
  approxWeight: z.boolean().optional(),
  extraGrams: z.number().optional(),
  shortGrams: z.number().optional(),
  smallVariety: z.boolean().optional(),
  useWithinDays: z.number().optional(),
});
export type PreviewChoice = z.infer<typeof choiceSchema>;

const lineStatus = z.enum(['matched', 'check', 'not_available', 'could_not_check']);
export type PreviewLineStatus = z.infer<typeof lineStatus>;

const previewLineSchema = z.object({
  foodId: z.string(),
  name: z.string(),
  toBuyGrams: z.number(),
  status: lineStatus,
  choice: choiceSchema.nullable(),
  notes: z.array(z.string()),
});
export type PreviewLine = z.infer<typeof previewLineSchema>;

const previewSchema = z.object({
  id: z.string(),
  planId: z.string(),
  expiresAt: z.string(),
  lines: z.array(previewLineSchema),
  totalInr: money,
  belowMinimum: z.boolean(),
  minimumOrderInr: money,
  counts: z.object({
    matched: z.number(),
    check: z.number(),
    notAvailable: z.number(),
    couldNotCheck: z.number(),
  }),
});
export type CartPreview = z.infer<typeof previewSchema>;

const fillResultSchema = z.object({
  added: z.array(z.object({ name: z.string(), productName: z.string().optional(), count: z.number() })),
  removed: z.array(z.object({ name: z.string(), reason: z.string() })),
  reduced: z.array(z.object({ name: z.string(), requested: z.number(), added: z.number() })),
  notAdded: z.array(z.object({ name: z.string(), status: z.string() })),
  previewTotalInr: money,
  itemsTotalInr: money,
  fees: z.array(z.object({ label: z.string(), amountInr: money })),
  otherChargesInr: money.nullable(),
  toPayInr: money.nullable(),
  priceChanges: z.array(z.object({ name: z.string(), previewUnitInr: money, swiggyUnitInr: money })),
  priceChanged: z.boolean(),
  belowMinimum: z.boolean(),
  minimumOrderInr: money,
  warnings: z.array(z.string()),
  message: z.string(),
});
export type FillResult = z.infer<typeof fillResultSchema>;

const billSchema = z.object({
  /** Stands for exactly this bill. The API orders nothing if the bill has changed since. */
  billId: z.string(),
  address: z.object({ label: z.string(), addressLine: z.string() }).nullable(),
  items: z.array(z.object({ name: z.string(), count: z.number(), totalInr: money })),
  itemsTotalInr: money,
  fees: z.array(z.object({ label: z.string(), amountInr: money })),
  toPayInr: money.nullable(),
  warnings: z.array(z.string()),
  payments: z.array(z.object({ id: z.string(), label: z.string(), kind: z.enum(['upi', 'cash']) })),
  /** Why this cart cannot be ordered here. null: it can. */
  blockedReason: z.string().nullable(),
  cancelHelp: z.string(),
});
export type CartBill = z.infer<typeof billSchema>;

const orderSchema = z.object({
  id: z.string(),
  status: z.enum(['placing', 'awaiting_payment', 'placed', 'failed', 'cancelled', 'cart_changed', 'unknown']),
  payment: z.enum(['upi', 'cash']),
  orderNumbers: z.array(z.string()),
  amountInr: money.nullable(),
  message: z.string(),
  pollMs: z.number().positive(),
  cancelHelp: z.string(),
});
export type SwiggyOrder = z.infer<typeof orderSchema>;
const newOrderSchema = orderSchema.extend({ payUrl: z.string().startsWith('https://').nullable() });
export type NewSwiggyOrder = z.infer<typeof newOrderSchema>;

// ---------------------------------------------------------------------------------------------
// Calls
// ---------------------------------------------------------------------------------------------

/** GET /instamart/status. null when the feature is off on the server (404 FEATURE_DISABLED). */
export async function fetchInstamartStatus(): Promise<InstamartStatus | null> {
  try {
    return await apiRequest('/instamart/status', statusSchema);
  } catch (err) {
    if (err instanceof ApiError && err.code === 'FEATURE_DISABLED') return null;
    throw err;
  }
}

export function fetchAddresses(): Promise<InstamartAddress[]> {
  return apiRequest('/instamart/addresses', addressesSchema).then((r) => r.items);
}

export function createPreview(planId: string, addressId: string): Promise<CartPreview> {
  return apiRequest(`/instamart/plans/${planId}/cart-preview`, previewSchema, { method: 'POST', body: { addressId } });
}

/** Fills the Swiggy cart. `include`: "please check" items the user ticked. Never orders or pays. */
export function fillCart(previewId: string, include: string[], replaceCart: boolean): Promise<FillResult> {
  return apiRequest(`/instamart/cart-previews/${previewId}/fill`, fillResultSchema, {
    method: 'POST',
    body: { confirm: true, include, replaceCart },
  });
}

// Swiggy can take long here. Giving up too early would look like a failed order that did go through.
const BILL_TIMEOUT_MS = 45_000;
const ORDER_TIMEOUT_MS = 120_000;
const ORDER_CHECK_TIMEOUT_MS = 60_000;

/** The bill of the filled cart, read from Swiggy now. Orders nothing. */
export function fetchBill(previewId: string): Promise<CartBill> {
  return apiRequest(`/instamart/cart-previews/${previewId}/bill`, billSchema, { timeoutMs: BILL_TIMEOUT_MS });
}

/** Places a REAL order. Only after the user saw this bill, chose how to pay and tapped "Place order". */
export function placeOrder(previewId: string, billId: string, paymentId: string): Promise<NewSwiggyOrder> {
  return apiRequest(`/instamart/cart-previews/${previewId}/order`, newOrderSchema, {
    method: 'POST',
    body: { confirm: true, billId, paymentId },
    timeoutMs: ORDER_TIMEOUT_MS,
  });
}

export function fetchOrder(orderId: string): Promise<SwiggyOrder> {
  return apiRequest(`/instamart/orders/${orderId}`, orderSchema, { timeoutMs: ORDER_CHECK_TIMEOUT_MS });
}

/** Opens Swiggy's payment page, which opens the user's UPI app. False if it could not be opened. */
export async function openPayment(payUrl: string): Promise<boolean> {
  try {
    await Linking.openURL(payUrl);
    return true;
  } catch {
    return false;
  }
}

export function disconnectInstamart(): Promise<null> {
  return apiRequest('/instamart/connection', noContent, { method: 'DELETE' });
}

// The one-time link code works once. The browser result and the deep link route can both see the same code,
// so both wait for the same request.
const completing = new Map<string, Promise<void>>();

/**
 * A used code is no problem when Swiggy is connected: Android opens the last link again when the app was started by it.
 * Without this check the user would be asked to connect, with a new OTP, for nothing.
 */
async function linkOnce(code: string): Promise<void> {
  try {
    await apiRequest('/instamart/connect/complete', completeSchema, { method: 'POST', body: { code } });
  } catch (err) {
    const used = err instanceof ApiError && err.code === 'LINK_EXPIRED';
    const status = used ? await fetchInstamartStatus().catch(() => null) : null;
    if (!status?.connected) throw err;
  }
}

/** POST /instamart/connect/complete, once per code. */
export function completeConnect(code: string): Promise<void> {
  let run = completing.get(code);
  if (!run) {
    run = linkOnce(code);
    completing.set(code, run);
    // A failed try may be repeated (for example offline); a used code stays answered.
    run.catch(() => completing.delete(code));
  }
  return run;
}

/** For tests and logout: forget the codes already sent. */
export function resetInstamartLinks(): void {
  completing.clear();
}

/** What the API's callback put on the deep link: a one-time code, or why the login did not work. */
export type ReturnParams = { code: string } | { error: 'expired' | 'denied' | 'failed' | 'missing' };

export function readReturnParams(params: { code?: unknown; error?: unknown }): ReturnParams {
  const pick = (v: unknown) => (Array.isArray(v) ? v[0] : v);
  const code = pick(params.code);
  const error = pick(params.error);
  if (typeof code === 'string' && code.length >= 20 && code.length <= 200) return { code };
  if (error === 'expired' || error === 'denied' || error === 'failed') return { error };
  return { error: 'missing' };
}

function paramsFromUrl(url: string): ReturnParams {
  const query = url.split('?')[1]?.split('#')[0] ?? '';
  const params = new URLSearchParams(query);
  return readReturnParams({ code: params.get('code') ?? undefined, error: params.get('error') ?? undefined });
}

/** The words for a login that did not finish. */
export function returnErrorText(error: Exclude<ReturnParams, { code: string }>['error']): { title: string; message: string } {
  if (error === 'denied') return { title: 'Swiggy was not connected', message: 'The Swiggy login was cancelled. You can try again any time.' };
  if (error === 'expired') return { title: 'The Swiggy login timed out', message: 'Logins are open for 10 minutes. Connect Swiggy again.' };
  if (error === 'failed') return { title: "Swiggy didn't answer", message: 'We could not finish the Swiggy login. Please try again in a few minutes.' };
  return { title: 'Swiggy was not connected', message: 'Something was missing from the Swiggy login. Connect Swiggy again.' };
}

export type ConnectOutcome = 'connected' | 'cancelled' | { error: Exclude<ReturnParams, { code: string }>['error'] };

/** The login cannot come back to this app, so it must not start: the user would type an OTP for nothing, every time. */
export class LoginReturnError extends Error {
  constructor(readonly reason: 'expoGo' | 'unreachable') {
    super('The Swiggy login cannot come back to this app');
    this.name = 'LoginReturnError';
  }
}

/**
 * In development Swiggy sends the browser back to http://localhost, which on a phone is the phone itself. It only
 * reaches the API through "adb reverse". Any other address is a real server.
 */
async function swiggyCanReturn(authorizeUrl: string): Promise<boolean> {
  const target = new URL(authorizeUrl).searchParams.get('redirect_uri');
  const local = target ? /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(?=\/)/.exec(target) : null;
  if (!local) return true;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
  try {
    return (await fetch(`${local[0]}${API_BASE_PATH}/health`, { method: 'GET', signal: controller.signal })).ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Opens Swiggy's login in an in-app browser. Swiggy sends the browser to our API, which sends it back to the app
 * with a one-time code; the app then links it with the user's own login. Only the user types their Swiggy details,
 * and only on Swiggy's page.
 */
export async function connectWithBrowser(): Promise<ConnectOutcome> {
  // Expo Go does not own eat2goal:// links. The answer would open the installed app instead, or nothing.
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) throw new LoginReturnError('expoGo');
  const { authorizeUrl } = await apiRequest('/instamart/connect', connectSchema, { method: 'POST' });
  if (!(await swiggyCanReturn(authorizeUrl))) throw new LoginReturnError('unreachable');
  // Only the browser bar is ours to colour. The address stays visible, so the user can see it is really Swiggy.
  const result = await WebBrowser.openAuthSessionAsync(authorizeUrl, CONNECT_RETURN_URL, { toolbarColor: colors.primary });
  if (result.type !== 'success') return 'cancelled';
  const params = paramsFromUrl(result.url);
  if ('error' in params) return { error: params.error };
  await completeConnect(params.code);
  return 'connected';
}

const opens = (url: string) =>
  Linking.openURL(url).then(
    () => true,
    () => false,
  );

/** Opens the Swiggy app at Instamart. False when it is not installed. */
export const openSwiggyApp = (): Promise<boolean> => opens(SWIGGY_APP_URL);

/** Opens swiggy.com, only after the user was told that it may ask them to log in. False if nothing could open it. */
export const openSwiggyWebsite = (): Promise<boolean> => opens(SWIGGY_WEB_URL);

// ---------------------------------------------------------------------------------------------
// Preview maths (on the API's numbers only)
// ---------------------------------------------------------------------------------------------

/** Lines the user can tick: "please check" with a product picked. They start unticked. */
export const isTickable = (line: PreviewLine) => line.status === 'check' && line.choice !== null;

/** Is it enough, and what is left over? Only the API's numbers, in plain words. */
export function amountText(line: PreviewLine): { text: string; tip: string | null; tone: 'good' | 'short' | 'unknown' } {
  const need = formatGrams(line.toBuyGrams);
  const c = line.choice;
  if (!c || c.totalGrams === undefined) return { text: `You need ${need}`, tip: null, tone: 'unknown' };
  const about = c.approxWeight ? 'about ' : '';
  if (c.shortGrams) {
    return { text: `${c.approxWeight ? 'About ' : ''}${formatGrams(c.shortGrams)} short. You need ${need}`, tip: null, tone: 'short' };
  }
  const extra = c.extraGrams ? `${about}${formatGrams(c.extraGrams)} extra` : null;
  return {
    text: `Enough: ${about}${formatGrams(c.totalGrams)}. You need ${need}`,
    tip: extra ? `${extra.charAt(0).toUpperCase()}${extra.slice(1)}${c.useWithinDays ? `. Use it within ${c.useWithinDays} days` : ' for later'}` : null,
    tone: 'good',
  };
}

/** The API's total (matched items) plus the "please check" items the user ticked. */
export function previewTotal(preview: CartPreview, ticked: ReadonlySet<string>): number {
  const extra = preview.lines
    .filter((l) => isTickable(l) && ticked.has(l.foodId))
    .reduce((sum, l) => sum + (l.choice?.totalInr ?? 0), 0);
  return Math.round((preview.totalInr + extra) * 100) / 100;
}

/** How many items go to the cart: every matched one with a product, and the ticked ones. */
export function itemsToAdd(preview: CartPreview, ticked: ReadonlySet<string>): number {
  return preview.lines.filter((l) => l.choice && (l.status === 'matched' || (l.status === 'check' && ticked.has(l.foodId)))).length;
}

export const isExpired = (preview: CartPreview, now = Date.now()) => new Date(preview.expiresAt).getTime() <= now;

/** "Rs 1,234.50", keeping paise when there are any. */
export function formatInr(n: number): string {
  const sign = n < 0 ? '-' : '';
  return `${sign}Rs ${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

/** "3:45 pm". */
export function formatTime(iso: string): string {
  const d = new Date(iso);
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? 'am' : 'pm'}`;
}

// ---------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------

export type InstamartProblemKind =
  | 'offline'
  | 'reconnect'
  | 'notConnected'
  | 'down'
  | 'expired'
  | 'cartNotEmpty'
  | 'inProgress'
  | 'alreadyFilled'
  | 'plan'
  | 'other';

export interface InstamartProblem {
  kind: InstamartProblemKind;
  title: string;
  message: string;
  offline: boolean;
}

/** A clear title, message and kind (what the screen offers next) for any Instamart failure. */
export function describeInstamartError(err: unknown): InstamartProblem {
  const make = (kind: InstamartProblemKind, title: string, message: string): InstamartProblem => ({ kind, title, message, offline: kind === 'offline' });
  if (err instanceof LoginReturnError) {
    return err.reason === 'expoGo'
      ? make('other', 'Open the Eat2Goal app to connect', 'Swiggy cannot send the login back to Expo Go, so it would ask for an OTP every time. Open the installed Eat2Goal app and connect there.')
      : make('other', "This phone can't finish the Swiggy login", 'Swiggy sends the login back to localhost, which this phone cannot reach, so it would ask for an OTP every time. Connect the phone by USB, run "adb reverse tcp:4000 tcp:4000", then try again.');
  }
  if (err instanceof NetworkError) return make('offline', "Can't reach Eat2Goal", err.message);
  if (!(err instanceof ApiError)) return make('other', 'Something went wrong', 'Please try again.');
  switch (err.code) {
    case 'INSTAMART_RECONNECT':
      return make('reconnect', 'Swiggy login expired', err.message);
    case 'INSTAMART_NOT_CONNECTED':
      return make('notConnected', 'Connect Swiggy first', err.message);
    case 'INSTAMART_UNAVAILABLE':
      return make('down', 'Swiggy is not answering', err.message);
    case 'PREVIEW_EXPIRED':
      return make('expired', 'Prices may have changed', err.message);
    case 'PREVIEW_OUTDATED':
      return make('expired', 'Your meals changed', err.message);
    case 'PLAN_REPLACED':
      return make('plan', 'You have a newer plan', err.message);
    case 'RATE_LIMITED': {
      const { title, message } = waitProblem(err)!;
      return make('other', title, message);
    }
    case 'CART_NOT_EMPTY':
      return make('cartNotEmpty', 'Replace your Swiggy cart?', err.message);
    case 'FILL_IN_PROGRESS':
      return make('inProgress', 'Your cart is being filled', err.message);
    case 'ALREADY_FILLED':
      return make('alreadyFilled', 'Your cart is already filled', `${err.message} Open Swiggy to check it and pay.`);
    case 'PLAN_NOT_APPROVED':
    case 'GROCERY_LIST_UNAVAILABLE':
    case 'NOTHING_TO_BUY':
    case 'NOT_ELIGIBLE':
      return make('plan', 'Nothing to fill yet', err.message);
    case 'INSTAMART_REJECTED':
      return make('down', 'Swiggy said no', err.message);
    default:
      if (err.status === 429) return make('other', 'Too many tries', 'Please wait a minute, then try again.');
      if (err.status >= 500) return make('down', 'Something went wrong on our side', 'Please try again in a few minutes.');
      return make('other', 'That did not work', err.message);
  }
}
