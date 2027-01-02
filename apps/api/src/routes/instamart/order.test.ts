import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { Types } from 'mongoose';
import { createApp } from '../../app.js';
import { loadEnv } from '../../config/env.js';
import { AccountDeletionModel } from '../../models/AccountDeletion.js';
import { FoodModel } from '../../models/Food.js';
import {
  InstamartConnectionModel,
  InstamartOrderModel,
  InstamartPreviewModel,
} from '../../models/Instamart.js';
import { MealPlanModel } from '../../models/MealPlan.js';
import { ProfileModel } from '../../models/Profile.js';
import { UserModel } from '../../models/User.js';
import { MockGoalParser } from '../../services/goal/GoalParser.js';
import { MockGoogleVerifier } from '../../services/google/GoogleVerifier.js';
import { MockInstamartClient } from '../../services/instamart/mockClient.js';
import { ConsoleSmsProvider } from '../../services/sms/SmsProvider.js';
import { startMongoMemory, stopMongoMemory } from '../../test/mongoMemory.js';
import { signAccessToken } from '../auth/jwtUtils.js';

// Mock Swiggy only: no real order is ever placed here.
/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

const JWT_SECRET = 'test-jwt-secret-32-characters-long!!';
const TOKEN_KEY = 'b'.repeat(64);
const REDIRECT_URI = 'http://localhost:4000/api/v1/instamart/callback';
const GPAY = 'app:gpay://upi/';

let clock: Date;
let mock: MockInstamartClient;
let app: ReturnType<typeof createApp>;
let phone = 0;
let riceId: Types.ObjectId;

const makeApp = (checkoutEnabled: boolean) =>
  createApp({
    webOrigin: 'http://localhost:5173',
    logger: pino({ level: 'silent' }),
    isProduction: false,
    jwtSecret: JWT_SECRET,
    jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!',
    otpSecret: 'test-otp-secret-16c',
    smsProvider: new ConsoleSmsProvider(),
    goalParser: new MockGoalParser(),
    googleVerifier: new MockGoogleVerifier(),
    healthEncryptionKey: 'a'.repeat(64),
    instamart: {
      client: mock,
      tokenKey: TOKEN_KEY,
      redirectUri: REDIRECT_URI,
      now: () => clock,
      checkoutEnabled,
    },
  });

beforeAll(async () => {
  await startMongoMemory();
  await Promise.all([InstamartOrderModel.init(), InstamartConnectionModel.init()]);
  const { insertedId } = await FoodModel.collection.insertOne({
    name: 'Rice',
    localNames: [],
    category: 'grain',
  } as never);
  riceId = insertedId as Types.ObjectId;
}, 300_000);
afterAll(stopMongoMemory);

beforeEach(() => {
  clock = new Date('2026-06-15T06:00:00Z');
  mock = new MockInstamartClient();
  mock.searchFallback = (query) => [
    {
      productId: 'p',
      displayName: query,
      inStock: true,
      isAvail: true,
      variations: [
        {
          spinId: 'spin-rice',
          skuId: 'sku-rice',
          quantityDescription: '1 kg',
          displayName: query,
          mrp: 120,
          offerPrice: 100,
          isInStockAndAvailable: true,
          vegClassifier: 'VEG',
        },
      ],
    },
  ];
  app = makeApp(true);
});
afterEach(async () => {
  await Promise.all(
    [
      UserModel,
      ProfileModel,
      MealPlanModel,
      InstamartConnectionModel,
      InstamartPreviewModel,
      InstamartOrderModel,
    ].map((m) => (m as typeof UserModel).deleteMany({})),
  );
});

const later = (minutes: number) => (clock = new Date(clock.getTime() + minutes * 60_000));
const checkouts = () => mock.calls.filter((c) => c.name === 'checkout');
const expectError = (response: { status: number; body: Json }, status: number, code: string) =>
  expect([response.status, response.body.error?.code], JSON.stringify(response.body)).toEqual([
    status,
    code,
  ]);

/** A connected user with a filled Swiggy cart: 2 kg of rice, Rs 200 and Rs 10 delivery. */
async function filledCart() {
  const user = await UserModel.create({
    phone: `+91772${String(++phone).padStart(7, '0')}`,
    role: 'user',
    tokenVersion: 0,
  });
  const id = user._id.toString();
  await ProfileModel.collection.insertOne({
    userId: user._id,
    dietType: 'veg',
    allergens: [],
    healthEligible: true,
  } as never);
  const token = signAccessToken(id, 'user', JWT_SECRET);
  const call = (method: 'get' | 'post' | 'delete', path: string, body?: object) => {
    const agent = request(app);
    const r = agent[method](`/api/v1/instamart${path}`)
      .set('Authorization', `Bearer ${token}`);
    return body ? r.send(body) : r;
  };
  const started = await call('post', '/connect');
  const { code, state } = mock.approve(started.body.authorizeUrl, id);
  const back = await request(app).get('/api/v1/instamart/callback').query({ code, state });
  const completeCode = new URL(back.headers.location!).searchParams.get('code');
  expect((await call('post', '/connect/complete', { code: completeCode })).status).toBe(200);
  const { insertedId } = await MealPlanModel.collection.insertOne({
    userId: user._id,
    status: 'approved',
    weekStart: new Date('2026-06-15'),
    grocery: { householdSize: 1, needs: [{ foodId: riceId, name: 'Rice', rawGrams: 2000 }] },
  } as never);
  const preview = await call('post', `/plans/${insertedId.toString()}/cart-preview`, {
    addressId: 'addr-home',
  });
  expect(preview.status, JSON.stringify(preview.body)).toBe(201);
  const base = `/cart-previews/${preview.body.id}`;
  return {
    id,
    call,
    base,
    account: mock.account(id),
    fill: () => call('post', `${base}/fill`, { confirm: true, replaceCart: true }),
    bill: async () => (await call('get', `${base}/bill`)).body as Json,
    order: (billId: string, paymentId = 'cash') =>
      call('post', `${base}/order`, { confirm: true, billId, paymentId }),
  };
}
async function ready() {
  const user = await filledCart();
  const filled = await user.fill();
  expect(filled.status, JSON.stringify(filled.body)).toBe(200);
  mock.calls.length = 0;
  return user;
}

describe('ordering is off by default', () => {
  it('every ordering route is refused and Swiggy is never asked', async () => {
    app = makeApp(false);
    const user = await ready();
    expectError(await user.call('get', `${user.base}/bill`), 404, 'CHECKOUT_DISABLED');
    expectError(await user.order('a'.repeat(64)), 404, 'CHECKOUT_DISABLED');
    expectError(await user.call('get', `/orders/${new Types.ObjectId()}`), 404, 'CHECKOUT_DISABLED');
    expect((await user.call('get', '/status')).body.checkoutEnabled).toBe(false);
    expect(mock.calls).toEqual([]);
  });

  it('the setting is false unless it says true', () => {
    const base = {
      NODE_ENV: 'production',
      WEB_ORIGIN: 'https://app.example',
      MONGODB_URI: 'mongodb://x',
      JWT_SECRET: 'x'.repeat(32),
      JWT_REFRESH_SECRET: 'y'.repeat(32),
      OTP_SECRET: 'z'.repeat(16),
      HEALTH_ENCRYPTION_KEY: 'a'.repeat(64),
      GOOGLE_CLIENT_ID: 'mock-web-id',
    };
    expect(loadEnv(base).INSTAMART_CHECKOUT_ENABLED).toBe(false);
    expect(loadEnv({ ...base, INSTAMART_CHECKOUT_ENABLED: 'true' }).INSTAMART_CHECKOUT_ENABLED).toBe(true);
  });
});

describe('bill', () => {
  it('shows items, address, fees, total and ways to pay, and orders nothing', async () => {
    const user = await ready();
    expect(await user.bill()).toMatchObject({
      address: { label: 'Home', addressLine: '12 Mock Street, Pune' },
      items: [{ name: 'Rice', count: 2, totalInr: 200 }],
      itemsTotalInr: 200,
      fees: [{ label: 'Delivery fee', amountInr: 10 }],
      toPayInr: 210,
      payments: [{ id: GPAY, kind: 'upi' }, { id: 'cash', kind: 'cash' }],
      blockedReason: null,
      cancelHelp: expect.stringContaining('080-67466729'),
    });
    expect(checkouts()).toHaveLength(0);
  });

  it('needs a login, your own preview, and a filled cart', async () => {
    const user = await filledCart();
    expectError(await user.call('get', `${user.base}/bill`), 409, 'CART_NOT_FILLED');
    const other = await filledCart();
    expectError(await other.call('get', `${user.base}/bill`), 404, 'NOT_FOUND');
    expectError(await request(app).get(`/api/v1/instamart${user.base}/bill`), 401, 'UNAUTHORIZED');
    expectError(await request(app).post(`/api/v1/instamart${user.base}/order`), 401, 'UNAUTHORIZED');
  });

  it('says why it cannot be ordered: empty cart, small cart, address gone', async () => {
    const user = await ready();
    const [rice] = user.account.cart;
    user.account.cart = [];
    expect((await user.bill()).blockedReason).toMatch(/empty/);
    user.account.cart = [{ ...rice!, quantity: 1, discountedFinalPrice: 50 }];
    const small = await user.bill();
    expect(small.blockedReason).toMatch(/minimum order is Rs 99/);
    expectError(await user.order(small.billId), 409, 'ORDER_BLOCKED');
    user.account.cart = [rice!];
    user.account.addresses = [];
    expect((await user.bill()).blockedReason).toMatch(/address/);
    expect(checkouts()).toHaveLength(0);
  });
});

describe('order', () => {
  it('remembers the plan, so a new plan can warn about ordered groceries', async () => {
    const user = await ready();
    const { billId } = await user.bill();
    expect((await user.order(billId)).status).toBe(201);
    const plan = await MealPlanModel.findOne({ userId: user.id }).lean();
    expect((await InstamartOrderModel.findOne({ userId: user.id }).lean())!.planId).toEqual(plan!._id);
  });

  it('a cart preview of a plan that was replaced cannot be filled', async () => {
    const user = await filledCart();
    const old = (await MealPlanModel.findOne({ userId: user.id }).lean())!;
    await MealPlanModel.collection.insertOne({ userId: old.userId, status: 'approved', weekStart: old.weekStart, replaces: old._id } as never);
    mock.calls.length = 0;
    expectError(await user.fill(), 409, 'PLAN_REPLACED');
    expectError(await user.call('post', `/plans/${old._id.toString()}/cart-preview`, { addressId: 'addr-home' }), 409, 'PLAN_REPLACED');
    expect(mock.calls).toEqual([]);
  });

  it('cash: placed once, and the same cart cannot be ordered again', async () => {
    const user = await ready();
    const { billId } = await user.bill();
    const done = await user.order(billId);
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect(done.body).toMatchObject({
      status: 'placed',
      orderNumbers: ['mock-order-1'],
      amountInr: 210,
      payUrl: null,
      message: 'Instamart order placed successfully.',
    });
    expect(checkouts()).toEqual([
      { name: 'checkout', args: { addressId: 'addr-home', payment: 'cash' } },
    ]);
    expectError(await user.order(billId), 409, 'ALREADY_ORDERED');
    expectError(await user.call('get', `${user.base}/bill`), 409, 'ALREADY_ORDERED');
    expect(checkouts()).toHaveLength(1);
  });

  it('needs confirm, a bill and an offered way to pay', async () => {
    const user = await ready();
    const { billId } = await user.bill();
    expectError(
      await user.call('post', `${user.base}/order`, { billId, paymentId: 'cash' }),
      400,
      'INVALID_BODY',
    );
    expectError(await user.order(billId, 'app:unknown'), 409, 'PAYMENT_UNAVAILABLE');
    expect(checkouts()).toHaveLength(0);
    expect(await InstamartOrderModel.countDocuments()).toBe(0);
  });

  it.each([
    ['a price', (u: Json) => (u.account.cart[0].discountedFinalPrice = 101)],
    ['a quantity', (u: Json) => (u.account.cart[0].quantity = 3)],
    ['a fee', () => (mock.fees = [{ label: 'Delivery fee', amountInr: 40 }])],
    ['the address text', (u: Json) => (u.account.addresses[0].addressLine = 'Somewhere else')],
  ])('%s changed after the user looked: nothing is ordered', async (_name, change) => {
    const user = await ready();
    const { billId } = await user.bill();
    change(user);
    expectError(await user.order(billId), 409, 'BILL_CHANGED');
    expect(checkouts()).toHaveLength(0);
    expect((await user.order((await user.bill()).billId)).body.status).toBe('placed');
  });

  it('an order that starts while the account is being deleted is never sent to Swiggy', async () => {
    const user = await ready();
    const { billId } = await user.bill();
    // The account is blocked after this request passed the login check.
    const create = InstamartOrderModel.create.bind(InstamartOrderModel) as Json;
    const spy = vi.spyOn(InstamartOrderModel, 'create').mockImplementation((async (doc: Json) => {
      await AccountDeletionModel.create({ _id: user.id, state: 'checking', since: clock });
      return create(doc);
    }) as Json);
    expectError(await user.order(billId), 401, 'UNAUTHORIZED');
    spy.mockRestore();
    expect(checkouts()).toHaveLength(0);
    expect(await InstamartOrderModel.countDocuments()).toBe(0);
    await AccountDeletionModel.deleteMany({});
  });

  it('a double tap orders once', async () => {
    const user = await ready();
    const { billId } = await user.bill();
    const answers = await Promise.all([1, 2, 3].map(() => user.order(billId)));
    expect(answers.filter((a) => a.status === 201)).toHaveLength(1);
    expect(checkouts()).toHaveLength(1);
  });

  it('Swiggy down before ordering: nothing is ordered, and it can be tried again', async () => {
    const user = await ready();
    const { billId } = await user.bill();
    mock.failNext('get_orders', 'unavailable');
    expectError(await user.order(billId), 503, 'INSTAMART_UNAVAILABLE');
    expect(checkouts()).toHaveLength(0);
    expect((await user.order(billId)).body.status).toBe('placed');
  });

  it('a lost answer: finds the new order in Swiggy, and does not order again', async () => {
    const user = await ready();
    user.account.orders = ['an-older-order'];
    mock.loseCheckoutAnswer = true;
    const done = await user.order((await user.bill()).billId);
    expect(done.body).toMatchObject({ status: 'placed', orderNumbers: ['mock-order-1'] });
    expect(checkouts()).toHaveLength(1);
  });

  it('a lost answer that cannot be settled is "unknown", blocks new orders, and can settle later', async () => {
    const user = await ready();
    const { billId } = await user.bill();
    mock.failNext('checkout', 'uncertain');
    const lost = await user.order(billId);
    expect(lost.body).toMatchObject({ status: 'unknown' });
    expect(lost.body.message).toMatch(/Check your orders in the Swiggy app/);
    expectError(await user.order(billId), 409, 'ORDER_IN_PROGRESS');
    expectError(await user.fill(), 409, 'ORDER_IN_PROGRESS');
    expect((await user.call('get', '/status')).body.activeOrderId).toBe(lost.body.id);
    user.account.orders.unshift('late-order');
    expect((await user.call('get', `/orders/${lost.body.id}`)).body).toMatchObject({
      status: 'placed',
      orderNumbers: ['late-order'],
    });
    expect(checkouts()).toHaveLength(1);
  });

  it('an order that never settles stops blocking after 15 minutes, and stays "unknown"', async () => {
    const user = await ready();
    mock.failNext('checkout', 'uncertain');
    const lost = await user.order((await user.bill()).billId);
    later(16);
    expect((await user.call('get', '/status')).body.activeOrderId).toBeNull();
    expect((await user.call('get', `/orders/${lost.body.id}`)).body.status).toBe('unknown');
  });

  it('Swiggy says no: failed with its reason, and can be tried again', async () => {
    const user = await ready();
    const { billId } = await user.bill();
    mock.failNext('checkout', 'rejected');
    const refused = await user.order(billId);
    expect(refused.body).toMatchObject({ status: 'failed' });
    expect(refused.body.message).toMatch(/Swiggy did not place the order/);
    expect((await user.order(billId)).body.status).toBe('placed');
  });

  it('a server stop before sending does not block for long', async () => {
    const user = await ready();
    await InstamartOrderModel.create({
      userId: user.id, previewId: new Types.ObjectId(), active: true, status: 'placing', payment: 'cash',
      startedAt: clock, holdUntil: new Date(clock.getTime() + 900_000), expiresAt: new Date(clock.getTime() + 9e8),
    });
    const { billId } = await user.bill();
    expectError(await user.order(billId), 409, 'ORDER_IN_PROGRESS');
    later(3);
    expect((await user.order(billId)).body.status).toBe('placed');
  });
});

describe('UPI', () => {
  async function paying() {
    const user = await ready();
    const started = await user.order((await user.bill()).billId, GPAY);
    expect(started.body, JSON.stringify(started.body)).toMatchObject({
      status: 'awaiting_payment',
      payUrl: 'https://mock.swiggy.test/pay/1',
      pollMs: 10_000,
    });
    return { ...user, check: async () => (await user.call('get', `/orders/${started.body.id}`)).body, orderId: started.body.id as string };
  }

  it('waits, then is placed when Swiggy confirms; the payment link is not stored', async () => {
    mock.paymentStatuses = [{ state: 'pending', confirmed: false }, { state: 'paid', confirmed: true }];
    const user = await paying();
    expect((await user.check()).status).toBe('awaiting_payment');
    expect(await user.check()).toMatchObject({ status: 'placed', orderNumbers: ['mock-order-1'] });
    expect(mock.calls.some((c) => c.name === 'confirm_order')).toBe(false);
    expect(JSON.stringify(await InstamartOrderModel.find().lean())).not.toContain('mock.swiggy.test');
  });

  it('paid but not confirmed: finishes the order; a refusal then tells about the refund', async () => {
    mock.paymentStatuses = [{ state: 'paid', confirmed: false }];
    expect((await (await paying()).check()).status).toBe('placed');
    mock.confirmResult = 'failed';
    const user = await ready();
    const started = await user.order((await user.bill()).billId, GPAY);
    const failed = (await user.call('get', `/orders/${started.body.id}`)).body;
    expect(failed.status).toBe('failed');
    expect(failed.message).toMatch(/refund/);
  });

  it.each(['failed', 'cancelled', 'cart_changed'] as const)('payment %s: finished, not confirmed, can order again', async (state) => {
    mock.paymentStatuses = [{ state, confirmed: false }];
    const user = await paying();
    expect((await user.check()).status).toBe(state);
    expect(mock.calls.some((c) => c.name === 'confirm_order')).toBe(false);
    expect((await user.order((await user.bill()).billId)).body.status).toBe('placed');
  });

  it('Swiggy down during the check: keeps waiting; time over: asks once to close it', async () => {
    mock.paymentStatuses = [{ state: 'pending', confirmed: false }];
    mock.confirmResult = 'failed';
    const user = await paying();
    mock.failNext('check_payment_status', 'unavailable');
    expect((await user.check()).status).toBe('awaiting_payment');
    later(6);
    expect(await user.check()).toMatchObject({ status: 'failed', message: expect.stringMatching(/time to pay is over/) });
  });

  it('time over and still not clear: unknown, and a late payment still counts', async () => {
    mock.paymentStatuses = [{ state: 'pending', confirmed: false }];
    mock.confirmResult = 'pending';
    const user = await paying();
    later(6);
    expect((await user.check()).status).toBe('unknown');
    mock.paymentStatuses = [{ state: 'paid', confirmed: true }];
    expect((await user.check()).status).toBe('placed');
  });

  it('another user cannot see the order; disconnect keeps an open one', async () => {
    mock.paymentStatuses = [{ state: 'pending', confirmed: false }];
    const user = await paying();
    const other = await filledCart();
    expectError(await other.call('get', `/orders/${user.orderId}`), 404, 'NOT_FOUND');
    expect((await user.call('delete', '/connection')).status).toBe(204);
    expect(await InstamartOrderModel.countDocuments({ userId: user.id })).toBe(1);
  });
});
