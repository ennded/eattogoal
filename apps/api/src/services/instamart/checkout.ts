import { createHash } from 'node:crypto';
import type { Types } from 'mongoose';
import { ApiError } from '../../middleware/errorHandler.js';
import {
  InstamartOrderModel,
  InstamartPreviewModel,
  type InstamartOrderDocument,
  type InstamartOrderStatus,
  type InstamartPreviewDocument,
} from '../../models/Instamart.js';
import { isAccountBlocked } from '../account/blocked.js';
import { assertCurrentList } from '../planner/activePlans.js';
import { InstamartError } from './errors.js';
import type { CheckoutResult, InstamartClient, PaymentOption } from './types.js';

// Places a Swiggy order from the cart that `fill` made. Only used when INSTAMART_CHECKOUT_ENABLED=true.
//
// Safety rules:
// - The user must have seen this exact bill (billId) and picked a payment option Swiggy offers right now.
// - One open order per user (unique index), so a double tap orders once.
// - checkout is sent once and never repeated. If its answer is lost, the user's Swiggy orders are compared with the
//   ones from just before. If that does not settle it, the status is "unknown" and the user is sent to Swiggy.
// - No UPI ID, card, address text or payment link is stored.

const MINIMUM_ORDER_INR = 99;
/** An order that never got an answer stops blocking new ones after this long. */
const HOLD_MS = 15 * 60 * 1000;
/** A row that never reached the "sent" step is from a stopped server: nothing was ordered. */
const NEVER_SENT_MS = 2 * 60 * 1000;
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
// Not faster: the API allows 300 requests in 15 minutes per user, and Swiggy's own check already waits.
const POLL_MS = { min: 10_000, max: 30_000 };
const PAY_WINDOW_MS = { min: 60_000, max: 30 * 60 * 1000, fallback: 5 * 60 * 1000 };

export const CANCEL_HELP = 'To cancel an order, call Swiggy customer care on 080-67466729.';

const clamp = (n: number, min: number, max: number) => Math.min(Math.max(n, min), max);
const money = (n: number) => Math.round(n * 100) / 100;

type Order = InstamartOrderDocument & { _id: Types.ObjectId };
type Preview = InstamartPreviewDocument & { _id: Types.ObjectId };

export interface CheckoutDeps {
  client: InstamartClient;
  withToken: <T>(userId: string, call: (accessToken: string) => Promise<T>) => Promise<T>;
  now: () => Date;
}

const MESSAGES: Record<InstamartOrderStatus, string> = {
  placing: 'Placing your order.',
  awaiting_payment: 'Finish the payment in your UPI app. We are waiting for Swiggy to confirm it.',
  placed: 'Instamart order placed successfully.',
  failed: 'The order was not placed.',
  cancelled: 'This order was cancelled. If you already paid, check the Swiggy app for the refund.',
  cart_changed: 'The price or stock changed, so the order was not placed. Check the new bill.',
  unknown:
    'We could not confirm if this order was placed. Check your orders in the Swiggy app before you order again.',
};

export class InstamartCheckout {
  constructor(private readonly deps: CheckoutDeps) {}

  private later = (ms: number) => new Date(this.deps.now().getTime() + ms);

  // ---------------------------------------------------------------------------------------------
  // The bill
  // ---------------------------------------------------------------------------------------------

  private async filledPreview(userId: string, previewId: string): Promise<Preview> {
    const preview = await InstamartPreviewModel.findOne({ _id: previewId, userId }).lean();
    if (!preview) throw new ApiError(404, 'NOT_FOUND', 'Preview not found');
    if (preview.expiresAt <= this.deps.now())
      throw new ApiError(410, 'PREVIEW_EXPIRED', 'This cart is too old. Check prices again.');
    if (preview.status !== 'filled')
      throw new ApiError(409, 'CART_NOT_FILLED', 'Fill your Swiggy cart first.');
    await assertCurrentList(preview);
    return preview;
  }

  /** Reads the cart, address and payment choices from Swiggy now. `billId` changes when anything the user sees changes. */
  private async readBill(userId: string, preview: Preview) {
    const { client, withToken } = this.deps;
    const [cart, addresses] = await Promise.all([
      withToken(userId, (t) => client.getCart(t)),
      withToken(userId, (t) => client.getAddresses(t)),
    ]);
    const found = addresses.find((a) => a.id === preview.addressId);
    const address = found
      ? {
          label: found.addressTag ?? found.addressCategory ?? 'Address',
          addressLine: found.addressLine,
        }
      : null;
    const items = cart.items.map((i) => ({
      name: i.itemName,
      count: i.quantity,
      totalInr: money(i.discountedFinalPrice * i.quantity),
    }));
    const itemsTotalInr = money(items.reduce((sum, i) => sum + i.totalInr, 0));
    const warnings = [cart.addressWarning, cart.cartWarning].filter((w): w is string => Boolean(w));

    let blockedReason: string | null = null;
    if (items.length === 0) blockedReason = 'Your Swiggy cart is empty. Fill it again.';
    else if (!address)
      blockedReason = 'This address is no longer in your Swiggy account. Pick another address.';
    else if (cart.unserviceableItems.length > 0 || cart.items.some((i) => !i.isInStockAndAvailable))
      blockedReason = 'Some items are not available for this address now. Fill your cart again.';
    else if (itemsTotalInr < MINIMUM_ORDER_INR)
      blockedReason = `Swiggy's minimum order is Rs ${MINIMUM_ORDER_INR}. Add more items.`;
    else if (cart.toPayInr === null)
      blockedReason = 'Swiggy did not send the final amount. Open Swiggy to check it and pay.';

    let payments: PaymentOption[] = [];
    if (!blockedReason) {
      payments = await withToken(userId, (t) => client.getPaymentOptions(t));
      if (payments.length === 0)
        blockedReason = 'Swiggy offers no payment here for this cart. Open Swiggy to pay.';
    }
    const seen = {
      addressId: preview.addressId,
      address,
      items: cart.items
        .map((i) => [i.spinId, i.skuId, i.quantity, i.discountedFinalPrice])
        .sort((a, b) => String(a).localeCompare(String(b))),
      fees: cart.fees,
      toPayInr: cart.toPayInr,
      warnings,
    };
    return {
      billId: createHash('sha256').update(JSON.stringify(seen)).digest('hex'),
      address,
      items,
      itemsTotalInr,
      fees: cart.fees,
      toPayInr: cart.toPayInr,
      warnings,
      payments,
      blockedReason,
      cancelHelp: CANCEL_HELP,
    };
  }

  /** What the user checks before ordering. Orders nothing. */
  async review(userId: string, previewId: string) {
    const preview = await this.filledPreview(userId, previewId);
    await this.refuseSecondOrder(preview._id);
    return this.readBill(userId, preview);
  }

  /** After an order the Swiggy cart is empty: say "already ordered", never "fill it again". */
  private async refuseSecondOrder(previewId: Types.ObjectId) {
    if (await InstamartOrderModel.exists({ previewId, status: 'placed' }))
      throw new ApiError(
        409,
        'ALREADY_ORDERED',
        'You already ordered this cart. See your orders in the Swiggy app.',
      );
  }

  // ---------------------------------------------------------------------------------------------
  // Ordering
  // ---------------------------------------------------------------------------------------------

  /** Orders that were never settled stop blocking the user after a while. They stay "unknown". */
  private async releaseOld(userId: string) {
    const now = this.deps.now();
    await InstamartOrderModel.deleteMany({
      userId,
      status: 'placing',
      sentAt: { $exists: false },
      startedAt: { $lte: new Date(now.getTime() - NEVER_SENT_MS) },
    });
    await InstamartOrderModel.updateMany(
      { userId, active: true, holdUntil: { $lte: now } },
      { $set: { status: 'unknown' }, $unset: { active: 1 } },
    );
  }

  /** The order that is still open, so the app can come back to it after it was closed. */
  async activeOrderId(userId: string): Promise<string | null> {
    await this.releaseOld(userId);
    const order = await InstamartOrderModel.findOne({ userId, active: true }).lean();
    return order?._id.toString() ?? null;
  }

  async placeOrder(
    userId: string,
    previewId: string,
    { billId, paymentId }: { billId: string; paymentId: string },
  ) {
    const { client, withToken, now } = this.deps;
    const preview = await this.filledPreview(userId, previewId);
    await this.releaseOld(userId);

    // The claim: the unique index allows one open order per user, so a double tap stops here.
    let orderId: Types.ObjectId;
    try {
      const created = await InstamartOrderModel.create({
        userId,
        previewId: preview._id,
        planId: preview.planId,
        active: true,
        status: 'placing',
        payment: paymentId === 'cash' ? 'cash' : 'upi',
        startedAt: now(),
        holdUntil: this.later(HOLD_MS),
        expiresAt: this.later(KEEP_MS),
      });
      orderId = created._id;
    } catch (err) {
      if ((err as { code?: number }).code === 11000)
        throw new ApiError(
          409,
          'ORDER_IN_PROGRESS',
          'You already have an order in progress. Wait for it to finish.',
        );
      throw err;
    }

    let option: PaymentOption;
    try {
      // Delete account blocks first and looks for open orders second. So either it sees this order, or this sees the block.
      if (await isAccountBlocked(userId)) throw new ApiError(401, 'UNAUTHORIZED', 'This account was deleted');
      await this.refuseSecondOrder(preview._id);
      // Again, now that this order stops new changes to the plan.
      await assertCurrentList(preview);
      const bill = await this.readBill(userId, preview);
      if (bill.billId !== billId)
        throw new ApiError(
          409,
          'BILL_CHANGED',
          'The bill changed. Nothing was ordered. Check it and choose how to pay again.',
        );
      if (bill.blockedReason) throw new ApiError(409, 'ORDER_BLOCKED', bill.blockedReason);
      const picked = bill.payments.find((p) => p.id === paymentId);
      if (!picked)
        throw new ApiError(
          409,
          'PAYMENT_UNAVAILABLE',
          'This way to pay is not offered any more. Nothing was ordered. Pick another one.',
        );
      option = picked;
      // Known before ordering, so a lost answer can be settled later.
      const before = await withToken(userId, (t) => client.recentOrderIds(t));
      await InstamartOrderModel.updateOne(
        { _id: orderId },
        { $set: { beforeOrderIds: before, amountInr: bill.toPayInr, sentAt: now() } },
      );
    } catch (err) {
      await InstamartOrderModel.deleteOne({ _id: orderId });
      throw err;
    }

    let result: CheckoutResult;
    try {
      result = await withToken(userId, (t) =>
        client.checkout(t, { addressId: preview.addressId, payment: option }),
      );
    } catch (err) {
      const refused = err instanceof InstamartError ? err : null;
      // A refused login means Swiggy did not start the order.
      if (refused && (refused.kind === 'auth' || refused.kind === 'reconnect')) {
        await InstamartOrderModel.deleteOne({ _id: orderId });
        throw err;
      }
      await this.reconcile(
        await this.load(userId, orderId),
        refused?.kind === 'rejected' ? refused.message : undefined,
      );
      return { ...toOrderDto(await this.load(userId, orderId)), payUrl: null };
    }

    if (result.state === 'placed') {
      await this.finish(orderId, 'placed', {
        orderIds: result.orderIds,
        ...(result.totalInr !== null ? { amountInr: result.totalInr } : {}),
        ...(result.failedCount > 0
          ? {
              note: `Swiggy placed ${result.orderIds.length} of ${result.orderIds.length + result.failedCount} orders. Check the Swiggy app for the rest.`,
            }
          : {}),
      });
      return { ...toOrderDto(await this.load(userId, orderId)), payUrl: null };
    }

    const payWindow = clamp(
      result.maxPollMs || PAY_WINDOW_MS.fallback,
      PAY_WINDOW_MS.min,
      PAY_WINDOW_MS.max,
    );
    await InstamartOrderModel.updateOne(
      { _id: orderId },
      {
        $set: {
          status: 'awaiting_payment',
          orderIds: [result.orderId],
          paymentRef: result.paasId,
          pollMs: clamp(result.pollMs, POLL_MS.min, POLL_MS.max),
          payUntil: this.later(payWindow),
          holdUntil: this.later(payWindow + HOLD_MS),
          ...(result.totalInr !== null ? { amountInr: result.totalInr } : {}),
        },
      },
    );
    return { ...toOrderDto(await this.load(userId, orderId)), payUrl: result.payUrl };
  }

  /** The order now. Asks Swiggy when it is still open. */
  async order(userId: string, orderId: string) {
    await this.releaseOld(userId);
    const order = await this.load(userId, orderId);
    if (order.active) {
      if (order.paymentRef) await this.settlePayment(order);
      else if (
        order.status === 'unknown' ||
        (order.sentAt && order.sentAt.getTime() <= this.deps.now().getTime() - NEVER_SENT_MS)
      )
        await this.reconcile(order);
    }
    return toOrderDto(await this.load(userId, orderId));
  }

  private async load(userId: string, orderId: string | Types.ObjectId): Promise<Order> {
    const order = await InstamartOrderModel.findOne({ _id: orderId, userId }).lean();
    if (!order) throw new ApiError(404, 'NOT_FOUND', 'Order not found');
    return order;
  }

  /** Closes an open order. An order that is already closed is not changed. */
  private async finish(
    orderId: Types.ObjectId,
    status: InstamartOrderStatus,
    extra: Partial<Pick<InstamartOrderDocument, 'orderIds' | 'amountInr' | 'note'>> = {},
  ) {
    await InstamartOrderModel.updateOne(
      { _id: orderId, active: true },
      { $set: { status, ...extra }, $unset: { active: 1 } },
    );
  }

  /**
   * The answer to checkout was lost, or Swiggy said no. Looks for an order that was not there before.
   * It stays "unknown" (and open) unless this is certain. Never orders again.
   */
  private async reconcile(order: Order, refusal?: string) {
    const { client, withToken } = this.deps;
    const recent = await withToken(order.userId.toString(), (t) => client.recentOrderIds(t)).catch(
      () => null,
    );
    const fresh = recent?.filter((id) => !order.beforeOrderIds.includes(id));
    if (fresh && fresh.length > 0 && order.payment === 'cash') {
      await this.finish(order._id, 'placed', { orderIds: fresh });
      return;
    }
    if (fresh && fresh.length === 0 && refusal !== undefined) {
      await this.finish(order._id, 'failed', { note: `Swiggy did not place the order: ${refusal}` });
      return;
    }
    await InstamartOrderModel.updateOne(
      { _id: order._id, active: true },
      { $set: { status: 'unknown' } },
    );
  }

  /** One look at a UPI payment, and the final step when Swiggy has not done it by itself. */
  private async settlePayment(order: Order) {
    const { client, withToken, now } = this.deps;
    const userId = order.userId.toString();
    const ref = { orderId: order.orderIds[0]!, paasId: order.paymentRef! };
    const tooLate = order.payUntil !== undefined && order.payUntil <= now();
    /** "Not known now" is not an answer: keep waiting. A lost Swiggy connection is told to the user. */
    const quiet = <T>(run: Promise<T>, fallback: T) =>
      run.catch((err: unknown) => {
        if (
          err instanceof InstamartError &&
          (err.kind === 'unavailable' || err.kind === 'uncertain' || err.kind === 'rejected')
        )
          return fallback;
        throw err;
      });

    const payment = await quiet(
      withToken(userId, (t) => client.checkPayment(t, ref)),
      { state: 'pending' as const, confirmed: false },
    );
    if (payment.confirmed) return this.finish(order._id, 'placed');
    if (payment.state === 'failed')
      return this.finish(order._id, 'failed', {
        note: 'The payment did not go through, so the order was not placed.',
      });
    if (payment.state === 'cancelled') return this.finish(order._id, 'cancelled');
    if (payment.state === 'cart_changed') return this.finish(order._id, 'cart_changed');
    if (payment.state === 'pending' && !tooLate) return;

    // Paid but not finished yet, or the time to pay is over: ask Swiggy to close the order.
    const result = await quiet(
      withToken(userId, (t) => client.confirmOrder(t, ref)),
      'pending' as const,
    );
    if (result === 'success') return this.finish(order._id, 'placed');
    if (result === 'failed')
      return this.finish(order._id, 'failed', {
        note:
          payment.state === 'paid'
            ? 'Swiggy got your payment but could not place the order. Check the Swiggy app for the refund.'
            : 'The time to pay is over, so the order was not placed.',
      });
    if (tooLate)
      await InstamartOrderModel.updateOne(
        { _id: order._id, active: true },
        { $set: { status: 'unknown' } },
      );
  }
}

function toOrderDto(order: Order) {
  return {
    id: order._id.toString(),
    status: order.status,
    payment: order.payment,
    orderNumbers: order.orderIds,
    amountInr: order.amountInr ?? null,
    message: order.note ?? MESSAGES[order.status],
    pollMs: order.pollMs ?? POLL_MS.min,
    cancelHelp: CANCEL_HELP,
  };
}
