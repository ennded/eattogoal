import { Writable } from 'node:stream';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { Types } from 'mongoose';
import { createApp } from '../../app.js';
import { loadEnv } from '../../config/env.js';
import { FoodModel } from '../../models/Food.js';
import {
  InstamartAuthStateModel,
  InstamartConnectionModel,
  InstamartPendingLinkModel,
  InstamartPreviewModel,
  InstamartRegistrationModel,
} from '../../models/Instamart.js';
import { GroceryItemModel } from '../../models/GroceryItem.js';
import { MealPlanModel } from '../../models/MealPlan.js';
import { PantryModel } from '../../models/Pantry.js';
import { ProfileModel } from '../../models/Profile.js';
import { UserModel } from '../../models/User.js';
import { MockGoalParser } from '../../services/goal/GoalParser.js';
import { MockGoogleVerifier } from '../../services/google/GoogleVerifier.js';
import { MockInstamartClient } from '../../services/instamart/mockClient.js';
import {
  deleteExpiredInstamartData,
  deleteInstamartUserData,
  FILL_STALE_MS,
} from '../../services/instamart/service.js';
import type { InstamartProduct } from '../../services/instamart/types.js';
import { ConsoleSmsProvider } from '../../services/sms/SmsProvider.js';
import { startMongoMemory, stopMongoMemory } from '../../test/mongoMemory.js';
import { signAccessToken } from '../auth/jwtUtils.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

const JWT_SECRET = 'test-jwt-secret-32-characters-long!!';
const TOKEN_KEY = 'b'.repeat(64);
const REDIRECT_URI = 'http://localhost:4000/api/v1/instamart/callback';
const DEEP_LINK = 'eat2goal://instamart/connected';

let clock: Date;
let mock: MockInstamartClient;
let app: ReturnType<typeof createApp>;
let logLines: string[];
let phone = 0;
let foods: Record<string, string>;

function makeApp(instamart = true) {
  const sink = new Writable({
    write(chunk, _enc, done) {
      logLines.push(chunk.toString());
      done();
    },
  });
  return createApp({
    webOrigin: 'http://localhost:5173',
    logger: pino({ level: 'info' }, sink),
    isProduction: false,
    jwtSecret: JWT_SECRET,
    jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!',
    otpSecret: 'test-otp-secret-16c',
    smsProvider: new ConsoleSmsProvider(),
    goalParser: new MockGoalParser(),
    googleVerifier: new MockGoogleVerifier(),
    healthEncryptionKey: 'a'.repeat(64),
    instamart: instamart
      ? { client: mock, tokenKey: TOKEN_KEY, redirectUri: REDIRECT_URI, now: () => clock }
      : undefined,
  });
}

/** A product named after the search word: 1 kg for Rs 100, veg. */
function product(
  name: string,
  extra: Partial<InstamartProduct['variations'][number]> = {},
): InstamartProduct {
  const slug = name.toLowerCase().replace(/\W+/g, '-');
  return {
    productId: `p-${slug}`,
    displayName: name,
    inStock: true,
    isAvail: true,
    variations: [
      {
        spinId: `spin-${slug}`,
        skuId: `sku-${slug}`,
        quantityDescription: '1 kg',
        displayName: name,
        mrp: 120,
        offerPrice: 100,
        isInStockAndAvailable: true,
        vegClassifier: 'VEG',
        ...extra,
      },
    ],
  };
}

beforeAll(async () => {
  await startMongoMemory();
  await Promise.all(
    [
      InstamartAuthStateModel,
      InstamartPendingLinkModel,
      InstamartConnectionModel,
      InstamartRegistrationModel,
    ].map((m) => (m as typeof InstamartAuthStateModel).init()),
  );
  // Only the fields the preview reads. Mock data.
  const rows = [
    { name: 'Toor Dal', localNames: ['Arhar Dal'], category: 'pulse' },
    { name: 'Rice', localNames: ['Chawal'], category: 'grain' },
    { name: 'Tomato', localNames: [], category: 'vegetable' },
  ];
  const inserted = await FoodModel.collection.insertMany(rows.map((r) => ({ ...r })));
  foods = Object.fromEntries(rows.map((r, i) => [r.name, inserted.insertedIds[i]!.toString()]));
}, 300_000);
afterAll(stopMongoMemory);

beforeEach(() => {
  clock = new Date('2026-06-15T06:00:00Z');
  logLines = [];
  mock = new MockInstamartClient();
  mock.searchFallback = (query) => [product(query)];
  app = makeApp();
});
afterEach(async () => {
  await Promise.all(
    [
      UserModel,
      ProfileModel,
      PantryModel,
      MealPlanModel,
      InstamartAuthStateModel,
      InstamartPendingLinkModel,
      InstamartConnectionModel,
      InstamartPreviewModel,
      InstamartRegistrationModel,
    ].map((m) => (m as typeof UserModel).deleteMany({})),
  );
});

const expectError = (response: { status: number; body: Json }, status: number, code: string) =>
  expect([response.status, response.body.error?.code], JSON.stringify(response.body)).toEqual([
    status,
    code,
  ]);

async function newUser(profile: Record<string, unknown> = {}) {
  const user = await UserModel.create({
    phone: `+91771${String(++phone).padStart(7, '0')}`,
    role: 'user',
    tokenVersion: 0,
  });
  await ProfileModel.collection.insertOne({
    userId: user._id,
    dietType: 'veg',
    allergens: [],
    healthEligible: true,
    ...profile,
  });
  const id = user._id.toString();
  const token = signAccessToken(id, 'user', JWT_SECRET);
  const call = (method: 'get' | 'post' | 'delete', path: string, body?: object) => {
    const agent = request(app);
    const r = agent[method](`/api/v1/instamart${path}`).set('Authorization', `Bearer ${token}`);
    return body ? r.send(body) : r;
  };
  return {
    id,
    call,
    /** Starts the login and logs in on "Swiggy". Returns what Swiggy sends back to the callback. */
    async startLogin(account = `acct-${id}`) {
      const started = await call('post', '/connect');
      expect(started.status, JSON.stringify(started.body)).toBe(200);
      return mock.approve(started.body.authorizeUrl, account);
    },
    /** The full connect: login, callback, then complete from the app. */
    async connect(account = `acct-${id}`) {
      const { code, state } = await this.startLogin(account);
      const completeCode = await callback(code, state);
      const done = await call('post', '/connect/complete', { code: completeCode });
      expect(done.status, JSON.stringify(done.body)).toBe(200);
      return account;
    },
    async approvedPlan(
      needs: Record<string, number> = { 'Toor Dal': 1400, Rice: 2500 },
      status = 'approved',
    ) {
      const { insertedId } = await MealPlanModel.collection.insertOne({
        userId: user._id,
        status,
        weekStart: new Date('2026-06-15'),
        grocery: {
          householdSize: 1,
          needs: Object.entries(needs).map(([name, rawGrams]) => ({
            foodId: new Types.ObjectId(foods[name]),
            name,
            rawGrams,
          })),
        },
      });
      return insertedId.toString();
    },
    async preview(planId?: string) {
      const response = await call(
        'post',
        `/plans/${planId ?? (await this.approvedPlan())}/cart-preview`,
        { addressId: 'addr-home' },
      );
      expect(response.status, JSON.stringify(response.body)).toBe(201);
      return response.body as Json;
    },
  };
}

/** Swiggy's redirect to our callback. Returns the one-time code from the app deep link. */
async function callback(code: string, state: string): Promise<string> {
  const response = await request(app).get(
    `/api/v1/instamart/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`,
  );
  expect(response.status).toBe(302);
  const target = new URL(response.headers.location!);
  expect(`${target.protocol}//${target.host}${target.pathname}`).toBe(DEEP_LINK);
  const completeCode = target.searchParams.get('code');
  expect(completeCode, response.headers.location).toBeTruthy();
  return completeCode!;
}

describe('feature flag and login', () => {
  it('flag off: every Instamart route says it is not available', async () => {
    app = makeApp(false);
    const user = await newUser();
    expectError(await user.call('get', '/status'), 404, 'FEATURE_DISABLED');
    expectError(
      await request(app).get('/api/v1/instamart/callback?code=x&state=y'),
      404,
      'FEATURE_DISABLED',
    );
  });

  it.each([
    ['post', '/connect'],
    ['post', '/connect/complete'],
    ['get', '/status'],
    ['delete', '/connection'],
    ['get', '/addresses'],
    ['post', `/plans/${new Types.ObjectId()}/cart-preview`],
    ['post', `/cart-previews/${new Types.ObjectId()}/fill`],
  ] as const)('%s %s needs a login', async (method, path) => {
    expectError(await request(app)[method](`/api/v1/instamart${path}`), 401, 'UNAUTHORIZED');
  });

  it('production refuses the mock client, in the app and in the env check', () => {
    expect(() =>
      createApp({
        ...({} as any),
        webOrigin: 'x',
        logger: pino({ level: 'silent' }),
        isProduction: true,
        instamart: { client: mock, tokenKey: TOKEN_KEY, redirectUri: REDIRECT_URI },
      }),
    ).toThrow(/mock Instamart/);
    const base = {
      NODE_ENV: 'production',
      WEB_ORIGIN: 'https://app.example',
      MONGODB_URI: 'mongodb://x',
      JWT_SECRET: 'x'.repeat(32),
      JWT_REFRESH_SECRET: 'y'.repeat(32),
      OTP_SECRET: 'z'.repeat(16),
      HEALTH_ENCRYPTION_KEY: 'a'.repeat(64),
      GOOGLE_CLIENT_ID: 'mock-web-id',
      INSTAMART_ENABLED: 'true',
      INSTAMART_TOKEN_KEY: TOKEN_KEY,
      SWIGGY_REDIRECT_URI: REDIRECT_URI,
    };
    expect(() => loadEnv({ ...base, INSTAMART_CLIENT: 'mock' })).toThrow(/mock Instamart client/);
    expect(() =>
      loadEnv({ ...base, INSTAMART_CLIENT: 'swiggy', INSTAMART_TOKEN_KEY: undefined }),
    ).toThrow(/INSTAMART_TOKEN_KEY/);
    expect(loadEnv({ ...base, INSTAMART_CLIENT: 'swiggy' }).INSTAMART_ENABLED).toBe(true);
    expect(
      loadEnv({ ...base, INSTAMART_ENABLED: undefined, INSTAMART_TOKEN_KEY: undefined })
        .INSTAMART_ENABLED,
    ).toBe(false);
  });
});

describe('connect', () => {
  it('connects with PKCE: tokens are encrypted, the app never gets them', async () => {
    const user = await newUser();
    const started = await user.call('post', '/connect');
    const url = new URL(started.body.authorizeUrl);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toBe(REDIRECT_URI);
    const { code, state } = mock.approve(started.body.authorizeUrl, 'acct-a');
    const completeCode = await callback(code, state);

    // Pending: not usable yet.
    expect(await InstamartConnectionModel.countDocuments()).toBe(0);
    expect((await user.call('get', '/status')).body).toEqual({
      connected: false,
      connectedAt: null,
      checkoutEnabled: false,
      activeOrderId: null,
    });

    const done = await user.call('post', '/connect/complete', { code: completeCode });
    expect(done.body).toMatchObject({ connected: true });
    expect(JSON.stringify(done.body)).not.toMatch(/mock-(access|refresh)/);
    const saved = await InstamartConnectionModel.findOne({ userId: user.id }).lean();
    expect(saved!.accessTokenEnc).not.toMatch(/mock-access/);
    expect(saved!.refreshTokenEnc).not.toMatch(/mock-refresh/);
    expect((await user.call('get', '/status')).body.connected).toBe(true);
    // The pending link and the login state were used up.
    expect(await InstamartPendingLinkModel.countDocuments()).toBe(0);
    expect(await InstamartAuthStateModel.countDocuments()).toBe(0);
    // One client registration, reused.
    await user.call('post', '/connect');
    expect(mock.calls.filter((c) => c.name === 'register')).toHaveLength(1);
  });

  it('a wrong, reused or expired state goes back to the app with an error and swaps no code', async () => {
    const user = await newUser();
    const { code, state } = await user.startLogin();
    const wrong = await request(app).get(
      `/api/v1/instamart/callback?code=${code}&state=not-the-state`,
    );
    expect(wrong.headers.location).toBe(`${DEEP_LINK}?error=expired`);

    await callback(code, state);
    const reused = await request(app).get(`/api/v1/instamart/callback?code=${code}&state=${state}`);
    expect(reused.headers.location).toBe(`${DEEP_LINK}?error=expired`);

    const later = await user.startLogin();
    clock = new Date(clock.getTime() + 11 * 60 * 1000);
    const expired = await request(app).get(
      `/api/v1/instamart/callback?code=${later.code}&state=${later.state}`,
    );
    expect(expired.headers.location).toBe(`${DEEP_LINK}?error=expired`);
    expect(mock.calls.filter((c) => c.name === 'exchange')).toHaveLength(1);
  });

  it('the redirect target never comes from the request', async () => {
    const user = await newUser();
    const { code, state } = await user.startLogin();
    const response = await request(app).get(
      `/api/v1/instamart/callback?code=${code}&state=${state}&redirect_uri=https://evil.example&next=https://evil.example`,
    );
    expect(response.headers.location!.startsWith(`${DEEP_LINK}?code=`)).toBe(true);
  });

  it('a different user cannot complete the link: 403, pending tokens deleted, Swiggy session ended', async () => {
    const victim = await newUser();
    const attacker = await newUser();
    const { code, state } = await attacker.startLogin('acct-attacker');
    const completeCode = await callback(code, state);

    expectError(
      await victim.call('post', '/connect/complete', { code: completeCode }),
      403,
      'LINK_NOT_YOURS',
    );
    expect(await InstamartConnectionModel.countDocuments()).toBe(0);
    expect(await InstamartPendingLinkModel.countDocuments()).toBe(0);
    expect(mock.calls.some((c) => c.name === 'logout')).toBe(true);
    // And the starter cannot use it afterwards either.
    expectError(
      await attacker.call('post', '/connect/complete', { code: completeCode }),
      400,
      'LINK_EXPIRED',
    );
  });

  it('the one-time code works once and for 5 minutes', async () => {
    const user = await newUser();
    const first = await user.startLogin();
    const code1 = await callback(first.code, first.state);
    clock = new Date(clock.getTime() + 6 * 60 * 1000);
    expectError(await user.call('post', '/connect/complete', { code: code1 }), 400, 'LINK_EXPIRED');

    const second = await user.startLogin();
    const code2 = await callback(second.code, second.state);
    expect((await user.call('post', '/connect/complete', { code: code2 })).status).toBe(200);
    expectError(await user.call('post', '/connect/complete', { code: code2 }), 400, 'LINK_EXPIRED');
  });

  it('disconnect ends the session and removes the connection and previews', async () => {
    const user = await newUser();
    const other = await newUser();
    await user.connect();
    await other.connect();
    await user.preview();
    await other.preview();
    expect((await user.call('delete', '/connection')).status).toBe(204);
    expect(mock.calls.some((c) => c.name === 'logout')).toBe(true);
    expect(await InstamartConnectionModel.countDocuments({ userId: user.id })).toBe(0);
    expect(await InstamartPreviewModel.countDocuments({ userId: user.id })).toBe(0);
    // Another user's data stays.
    expect(await InstamartConnectionModel.countDocuments({ userId: other.id })).toBe(1);
    expect(await InstamartPreviewModel.countDocuments({ userId: other.id })).toBe(1);
  });
});

describe('tokens', () => {
  it('refreshes an expiring token and saves the rotated refresh token', async () => {
    const user = await newUser();
    mock.expiresIn = 120;
    await user.connect();
    const before = await InstamartConnectionModel.findOne({ userId: user.id }).lean();
    clock = new Date(clock.getTime() + 90 * 1000); // 30 s left: refresh first
    mock.expiresIn = 432_000;
    expect((await user.call('get', '/addresses')).status).toBe(200);
    const after = await InstamartConnectionModel.findOne({ userId: user.id }).lean();
    expect(mock.calls.filter((c) => c.name === 'refresh')).toHaveLength(1);
    expect(after!.refreshTokenHash).not.toBe(before!.refreshTokenHash);
    expect(after!.accessExpiresAt.getTime()).toBeGreaterThan(before!.accessExpiresAt.getTime());
  });

  it('two requests at once refresh once; the loser uses the winner token', async () => {
    const user = await newUser();
    mock.expiresIn = 30;
    await user.connect();
    mock.expiresIn = 432_000;
    const [a, b] = await Promise.all([
      user.call('get', '/addresses'),
      user.call('get', '/addresses'),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await InstamartConnectionModel.countDocuments({ userId: user.id })).toBe(1);
    // The saved refresh token still works (it was not replaced by a refused one).
    clock = new Date(clock.getTime() + 432_000 * 1000);
    expect((await user.call('get', '/addresses')).status).toBe(200);
  });

  it('a refused access token is refreshed once and the call tried again', async () => {
    const user = await newUser();
    await user.connect();
    mock.expireAccessTokens();
    const response = await user.call('get', '/addresses');
    expect(response.status).toBe(200);
    expect(response.body.items[0]).toMatchObject({ id: 'addr-home', label: 'Home' });
  });

  it('parallel searches with a refused token refresh once and keep the connection', async () => {
    const user = await newUser();
    await user.connect();
    mock.expireAccessTokens();
    mock.searchDelayMs = 10;
    const preview = await user.preview(
      await user.approvedPlan({ 'Toor Dal': 500, Rice: 500, Tomato: 500 }),
    );
    expect(preview.counts.matched).toBe(3);
    expect(mock.calls.filter((c) => c.name === 'refresh')).toHaveLength(1);
    expect(await InstamartConnectionModel.countDocuments({ userId: user.id })).toBe(1);
  });

  it('a refused refresh token asks the user to connect again and removes the connection', async () => {
    const user = await newUser();
    await user.connect();
    mock.expireAccessTokens();
    mock.failNext('refresh', 'reconnect');
    expectError(await user.call('get', '/addresses'), 409, 'INSTAMART_RECONNECT');
    expect(await InstamartConnectionModel.countDocuments({ userId: user.id })).toBe(0);
    expectError(await user.call('get', '/addresses'), 409, 'INSTAMART_NOT_CONNECTED');
  });

  it('a session ended by Swiggy (419) is not kept as connected', async () => {
    const user = await newUser();
    await user.connect();
    mock.failNext('get_addresses', 'reconnect');
    expectError(await user.call('get', '/addresses'), 409, 'INSTAMART_RECONNECT');
    expect((await user.call('get', '/status')).body.connected).toBe(false);
  });

  it('a second fill needs no new login, also after an API restart and a renewed token', async () => {
    const user = await newUser();
    await user.connect();
    const first = await user.preview();
    const fill = (id: string) =>
      user.call('post', `/cart-previews/${id}/fill`, { confirm: true, replaceCart: true });
    expect((await fill(first.id)).status).toBe(200);
    app = makeApp(); // a new service with nothing in memory, as after a restart
    clock = new Date(clock.getTime() + 432_000 * 1000); // the access token is over: it must be renewed
    expect((await user.call('get', '/status')).body.connected).toBe(true);
    const second = await user.preview();
    const filled = await fill(second.id);
    expect(filled.status, JSON.stringify(filled.body)).toBe(200);
    expect(mock.calls.filter((c) => c.name === 'refresh')).toHaveLength(1);
    expect(mock.calls.filter((c) => c.name === 'exchange')).toHaveLength(1);
  });

  it.each(['get_addresses', 'refresh'])(
    'Swiggy not answering (%s) keeps the connection',
    async (tool) => {
      const user = await newUser();
      await user.connect();
      if (tool === 'refresh') mock.expireAccessTokens();
      mock.failNext(tool, 'unavailable');
      expectError(await user.call('get', '/addresses'), 503, 'INSTAMART_UNAVAILABLE');
      expect((await user.call('get', '/status')).body.connected).toBe(true);
      expect((await user.call('get', '/addresses')).status).toBe(200);
    },
  );

  it('tokens, codes and states never appear in logs', async () => {
    const user = await newUser();
    const { code, state } = await user.startLogin();
    const completeCode = await callback(code, state);
    await user.call('post', '/connect/complete', { code: completeCode });
    await user.call('get', '/addresses');
    const conn = await InstamartConnectionModel.findOne({ userId: user.id }).lean();
    const logs = logLines.join('\n');
    expect(logs).toContain('/api/v1/instamart/callback');
    for (const [label, secret] of Object.entries({
      code,
      state,
      completeCode,
      access: conn!.accessTokenEnc,
      refresh: conn!.refreshTokenEnc,
    })) {
      expect(
        logs.includes(secret),
        `${label} in logs: ${logs
          .split('\n')
          .find((l) => l.includes(secret))
          ?.slice(0, 400)}`,
      ).toBe(false);
    }
    expect(logs).not.toMatch(/mock-(access|refresh)-/);
  });
});

describe('preview', () => {
  it('only an approved plan of your own, with Swiggy connected', async () => {
    const user = await newUser();
    const other = await newUser();
    expectError(
      await user.call('post', `/plans/${await user.approvedPlan()}/cart-preview`, {
        addressId: 'addr-home',
      }),
      409,
      'INSTAMART_NOT_CONNECTED',
    );
    await user.connect();
    expectError(
      await user.call('post', `/plans/${await other.approvedPlan()}/cart-preview`, {
        addressId: 'addr-home',
      }),
      404,
      'NOT_FOUND',
    );
    expectError(
      await user.call(
        'post',
        `/plans/${await user.approvedPlan(undefined, 'draft')}/cart-preview`,
        { addressId: 'addr-home' },
      ),
      409,
      'PLAN_NOT_APPROVED',
    );
    expectError(
      await user.call('post', `/plans/${await user.approvedPlan()}/cart-preview`, {}),
      400,
      'INVALID_BODY',
    );
  });

  it('an out-of-scope user gets the doctor message', async () => {
    const user = await newUser({ healthEligible: false });
    const response = await user.call('post', `/plans/${await user.approvedPlan()}/cart-preview`, {
      addressId: 'addr-home',
    });
    expect(response.status).toBe(403);
    expect(mock.calls.some((c) => c.name === 'search_products')).toBe(false);
  });

  it('shows products, packs, prices, total and the Rs 99 minimum; sends only food names', async () => {
    const user = await newUser({
      dietType: 'veg',
      allergens: [],
      conditions: ['secret-condition'],
      weightKg: 81,
    });
    await user.connect();
    mock.catalog.set('rice', [
      product('Rice', { quantityDescription: '5 kg', offerPrice: 300 }),
      product('Basmati Rice', { quantityDescription: '1 kg', offerPrice: 90 }),
    ]);
    const preview = await user.preview();
    const dal = preview.lines.find((l: Json) => l.name === 'Toor Dal');
    const rice = preview.lines.find((l: Json) => l.name === 'Rice');
    expect(dal).toMatchObject({
      status: 'matched',
      choice: { count: 2, unitPriceInr: 100, totalInr: 200 },
    });
    // Basmati is cheaper, but it is a specific type: the plain rice is picked.
    expect(rice).toMatchObject({
      status: 'matched',
      choice: { productName: 'Rice', count: 1, totalInr: 300 },
    });
    expect(preview).toMatchObject({
      totalInr: 500,
      belowMinimum: false,
      minimumOrderInr: 99,
      counts: { matched: 2 },
    });

    const searches = mock.calls.filter((c) => c.name === 'search_products');
    expect(searches.map((c) => c.args)).toEqual(
      expect.arrayContaining([
        { query: 'Toor Dal', addressId: 'addr-home' },
        { query: 'Rice', addressId: 'addr-home' },
      ]),
    );
    const sent = JSON.stringify(mock.calls);
    expect(sent).not.toMatch(/secret-condition|81|veg"|weight/);
  });

  it('food sold by the piece uses its saved weight, and extra fresh food gets a "use within" tip', async () => {
    const user = await newUser();
    await user.connect();
    const tomatoId = new Types.ObjectId(foods['Tomato']);
    await FoodModel.collection.updateOne({ _id: tomatoId }, { $set: { gramsPerPiece: 80, category: 'vegetable' } });
    const { insertedId } = await GroceryItemModel.collection.insertOne({
      name: 'Tomato pack', foodIds: [tomatoId], packSizes: [{ label: '500g', grams: 500 }], shelfLifeDays: 5, pricePer100g: 4, priceSource: 'mock',
    } as never);
    mock.catalog.set('tomato', [product('Tomato', { quantityDescription: '6 Pieces', offerPrice: 30 })]);
    try {
      const preview = await user.preview(await user.approvedPlan({ Tomato: 300 }));
      expect(preview.lines[0]).toMatchObject({
        status: 'matched',
        choice: { count: 1, totalGrams: 480, extraGrams: 180, approxWeight: true, useWithinDays: 5 },
      });
    } finally {
      await FoodModel.collection.updateOne({ _id: tomatoId }, { $unset: { gramsPerPiece: 1 } });
      await GroceryItemModel.collection.deleteOne({ _id: insertedId });
    }
  });

  it('pantry stock is not bought; out of stock and not found are shown', async () => {
    const user = await newUser();
    await user.connect();
    await PantryModel.collection.insertOne({
      userId: new Types.ObjectId(user.id),
      items: [{ foodId: new Types.ObjectId(foods['Tomato']), grams: 5000 }],
    });
    mock.catalog.set('toor dal', [product('Toor Dal', { isInStockAndAvailable: false })]);
    mock.catalog.set('rice', []);
    // Other names are searched too when the name finds nothing valid, and find nothing here.
    mock.catalog.set('chawal', []);
    mock.catalog.set('arhar dal', []);
    const preview = await user.preview(
      await user.approvedPlan({ 'Toor Dal': 500, Rice: 500, Tomato: 300 }),
    );
    expect(preview.lines.map((l: Json) => [l.name, l.status, l.notes[0]]).sort()).toEqual([
      ['Rice', 'not_available', 'Not available on Instamart.'],
      ['Toor Dal', 'not_available', 'Out of stock right now.'],
    ]);
    expect(preview).toMatchObject({ totalInr: 0, belowMinimum: true });
  });

  it('unknown veg field is "please check" for veg users; packaged food is "please check" with allergies', async () => {
    const veg = await newUser({ dietType: 'veg' });
    await veg.connect();
    mock.catalog.set('toor dal', [product('Toor Dal', { vegClassifier: undefined })]);
    const vegPreview = await veg.preview(await veg.approvedPlan({ 'Toor Dal': 500, Tomato: 300 }));
    expect(vegPreview.lines.find((l: Json) => l.name === 'Toor Dal')).toMatchObject({
      status: 'check',
    });
    // "Please check" items are not in the total.
    expect(vegPreview.totalInr).toBe(100);

    const allergic = await newUser({ dietType: 'nonveg', allergens: ['milk'] });
    await allergic.connect();
    const preview = await allergic.preview(await allergic.approvedPlan({ Rice: 500, Tomato: 300 }));
    expect(preview.lines.map((l: Json) => [l.name, l.status])).toEqual([
      ['Rice', 'check'],
      ['Tomato', 'matched'],
    ]);
  });

  it('searches at most 3 at once; failed searches are "could not check", all failed is 503', async () => {
    const user = await newUser();
    await user.connect();
    mock.searchDelayMs = 20;
    const plan = await user.approvedPlan({ 'Toor Dal': 500, Rice: 500, Tomato: 500 });
    await FoodModel.collection.insertMany(
      ['Moong Dal', 'Onion'].map((name) => ({ name, localNames: [], category: 'vegetable' })),
    );
    const extra = await FoodModel.find({ name: { $in: ['Moong Dal', 'Onion'] } }).lean();
    await MealPlanModel.collection.updateOne({ _id: new Types.ObjectId(plan) }, {
      $push: {
        'grocery.needs': {
          $each: extra.map((f) => ({ foodId: f._id, name: f.name, rawGrams: 500 })),
        },
      },
    } as Json);
    mock.failNext('search_products', 'unavailable', 2);
    const preview = await user.preview(plan);
    expect(mock.maxSearchesAtOnce).toBe(3);
    expect(preview.counts).toMatchObject({ couldNotCheck: 2, matched: 3 });
    expect(preview.lines.filter((l: Json) => l.status === 'could_not_check')[0].notes[0]).toMatch(
      /did not answer/,
    );
    await FoodModel.deleteMany({ name: { $in: ['Moong Dal', 'Onion'] } });

    mock.failNext('search_products', 'unavailable', 10);
    expectError(
      await user.call('post', `/plans/${await user.approvedPlan()}/cart-preview`, {
        addressId: 'addr-home',
      }),
      503,
      'INSTAMART_UNAVAILABLE',
    );
  });

  it('Swiggy down when listing addresses: 503, not a crash', async () => {
    const user = await newUser();
    await user.connect();
    mock.failNext('get_addresses', 'unavailable');
    expectError(await user.call('get', '/addresses'), 503, 'INSTAMART_UNAVAILABLE');
  });
});

describe('fill', () => {
  async function ready() {
    const user = await newUser();
    const account = await user.connect();
    const preview = await user.preview();
    return { user, account, preview };
  }

  it('needs confirm: true; another user cannot fill your preview', async () => {
    const { user, preview } = await ready();
    const other = await newUser();
    await other.connect();
    expectError(
      await user.call('post', `/cart-previews/${preview.id}/fill`, {}),
      400,
      'INVALID_BODY',
    );
    expectError(
      await other.call('post', `/cart-previews/${preview.id}/fill`, { confirm: true }),
      404,
      'NOT_FOUND',
    );
    expect(mock.calls.some((c) => c.name === 'update_cart')).toBe(false);
  });

  it('fills the cart, then reads it back; never orders', async () => {
    const { user, account, preview } = await ready();
    const response = await user.call('post', `/cart-previews/${preview.id}/fill`, {
      confirm: true,
    });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.body).toMatchObject({
      removed: [],
      reduced: [],
      priceChanged: false,
      priceChanges: [],
      previewTotalInr: preview.totalInr,
      itemsTotalInr: preview.totalInr,
      fees: [{ label: 'Delivery fee', amountInr: 10 }],
      otherChargesInr: 10,
      toPayInr: preview.totalInr + 10,
      belowMinimum: false,
    });
    expect(
      mock
        .account(account)
        .cart.map((i) => [i.spinId, i.quantity])
        .sort(),
    ).toEqual([
      ['spin-rice', 3],
      ['spin-toor-dal', 2],
    ]);
    const names = mock.calls.map((c) => c.name);
    expect(names.slice(-3)).toEqual(['get_cart', 'update_cart', 'get_cart']);
    expect(names.some((n) => /checkout|order|pay/.test(n))).toBe(false);
    expectError(
      await user.call('post', `/cart-previews/${preview.id}/fill`, { confirm: true }),
      409,
      'ALREADY_FILLED',
    );
  });

  it('a cart with items needs a second confirm, because it will be replaced', async () => {
    const { user, account, preview } = await ready();
    mock.account(account).cart = [
      {
        spinId: 'old',
        skuId: 'old',
        quantity: 1,
        itemName: 'Chips',
        isInStockAndAvailable: true,
        mrp: 20,
        discountedFinalPrice: 20,
      },
    ];
    const first = await user.call('post', `/cart-previews/${preview.id}/fill`, { confirm: true });
    expectError(first, 409, 'CART_NOT_EMPTY');
    expect(first.body.error.details).toEqual({ itemCount: 1, recovered: false });
    expect(mock.calls.some((c) => c.name === 'update_cart')).toBe(false);
    const second = await user.call('post', `/cart-previews/${preview.id}/fill`, {
      confirm: true,
      replaceCart: true,
    });
    expect(second.status).toBe(200);
    expect(mock.account(account).cart.some((i) => i.spinId === 'old')).toBe(false);
  });

  it('a double tap fills once', async () => {
    const { user, preview } = await ready();
    const [a, b] = await Promise.all([
      user.call('post', `/cart-previews/${preview.id}/fill`, { confirm: true }),
      user.call('post', `/cart-previews/${preview.id}/fill`, { confirm: true }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(mock.calls.filter((c) => c.name === 'update_cart')).toHaveLength(1);
  });

  it('a fill cut off by a server stop: blocked while fresh, then reads the cart first and can be retried', async () => {
    const { user, account, preview } = await ready();
    // The server stopped right after update_cart: the preview stays "filling" and the cart has the items.
    await InstamartPreviewModel.updateOne(
      { _id: preview.id },
      { status: 'filling', fillStartedAt: clock },
    );
    mock.account(account).cart = [
      {
        spinId: 'spin-rice',
        skuId: 'sku-rice',
        quantity: 3,
        itemName: 'Rice',
        isInStockAndAvailable: true,
        mrp: 120,
        discountedFinalPrice: 100,
      },
    ];
    expectError(
      await user.call('post', `/cart-previews/${preview.id}/fill`, { confirm: true }),
      409,
      'FILL_IN_PROGRESS',
    );

    clock = new Date(clock.getTime() + FILL_STALE_MS + 1000);
    const retry = await user.call('post', `/cart-previews/${preview.id}/fill`, { confirm: true });
    expectError(retry, 409, 'CART_NOT_EMPTY');
    expect(retry.body.error.details).toEqual({ itemCount: 1, recovered: true });
    expect(mock.calls.at(-1)!.name).toBe('get_cart');
    // Not stuck: back to ready, and the second confirm fills it.
    expect((await InstamartPreviewModel.findById(preview.id).lean())!.status).toBe('ready');
    expect(
      (
        await user.call('post', `/cart-previews/${preview.id}/fill`, {
          confirm: true,
          replaceCart: true,
        })
      ).status,
    ).toBe(200);
  });

  it('reports removed and reduced items, price changes and the minimum', async () => {
    const { user, preview } = await ready();
    mock.outOfStockOnUpdate.add('spin-toor-dal');
    mock.capOnUpdate.set('spin-rice', 2);
    mock.priceOnUpdate.set('spin-rice', 45);
    const response = await user.call('post', `/cart-previews/${preview.id}/fill`, {
      confirm: true,
    });
    expect(response.body).toMatchObject({
      removed: [{ name: 'Toor Dal', reason: 'Out of stock' }],
      reduced: [{ name: 'Rice', requested: 3, added: 2 }],
      priceChanges: [{ name: 'Rice', previewUnitInr: 100, swiggyUnitInr: 45 }],
      priceChanged: true,
      previewTotalInr: 500,
      itemsTotalInr: 90,
      toPayInr: 100,
      belowMinimum: true,
      minimumOrderInr: 99,
    });
  });

  it('fees are not a price change: Rs 254 of items, Rs 264 to pay', async () => {
    const user = await newUser();
    await user.connect();
    mock.catalog.set('toor dal', [
      product('Toor Dal', { quantityDescription: '2 kg', offerPrice: 154 }),
    ]);
    mock.catalog.set('rice', [product('Rice', { quantityDescription: '5 kg', offerPrice: 100 })]);
    mock.fees = [
      { label: 'Handling fee', amountInr: 5 },
      { label: 'Delivery fee', amountInr: 5 },
    ];
    const preview = await user.preview();
    expect(preview.totalInr).toBe(254);
    const response = await user.call('post', `/cart-previews/${preview.id}/fill`, {
      confirm: true,
    });
    expect(response.body).toMatchObject({
      previewTotalInr: 254,
      itemsTotalInr: 254,
      fees: [
        { label: 'Handling fee', amountInr: 5 },
        { label: 'Delivery fee', amountInr: 5 },
      ],
      otherChargesInr: 10,
      toPayInr: 264,
      priceChanged: false,
      priceChanges: [],
    });
  });

  it('"please check" items are added only when the user includes them', async () => {
    const user = await newUser({ dietType: 'veg' });
    const account = await user.connect();
    mock.catalog.set('toor dal', [product('Toor Dal', { vegClassifier: undefined })]);
    const preview = await user.preview();
    expect(
      (await user.call('post', `/cart-previews/${preview.id}/fill`, { confirm: true })).status,
    ).toBe(200);
    expect(mock.account(account).cart.map((i) => i.spinId)).toEqual(['spin-rice']);

    const again = await user.preview();
    expectError(
      await user.call('post', `/cart-previews/${again.id}/fill`, {
        confirm: true,
        include: [foods['Rice']],
        replaceCart: true,
      }),
      400,
      'UNKNOWN_ITEM',
    );
    expect(
      (
        await user.call('post', `/cart-previews/${again.id}/fill`, {
          confirm: true,
          include: [foods['Toor Dal']],
          replaceCart: true,
        })
      ).status,
    ).toBe(200);
    expect(
      mock
        .account(account)
        .cart.map((i) => i.spinId)
        .sort(),
    ).toEqual(['spin-rice', 'spin-toor-dal']);
  });

  it('Swiggy down during the fill: 503 and the preview can be tried again', async () => {
    const { user, preview } = await ready();
    mock.failNext('update_cart', 'unavailable');
    expectError(
      await user.call('post', `/cart-previews/${preview.id}/fill`, { confirm: true }),
      503,
      'INSTAMART_UNAVAILABLE',
    );
    expect((await InstamartPreviewModel.findById(preview.id).lean())!.status).toBe('ready');
    expect(
      (await user.call('post', `/cart-previews/${preview.id}/fill`, { confirm: true })).status,
    ).toBe(200);
  });

  it('an expired preview cannot be filled', async () => {
    const { user, preview } = await ready();
    clock = new Date(clock.getTime() + 31 * 60 * 1000);
    expectError(
      await user.call('post', `/cart-previews/${preview.id}/fill`, { confirm: true }),
      410,
      'PREVIEW_EXPIRED',
    );
  });
});

describe('cleanup', () => {
  it('deletes expired previews, states and pending links; deleteInstamartUserData removes one user only', async () => {
    const user = await newUser();
    const other = await newUser();
    await user.connect();
    await other.connect();
    await user.preview();
    await other.preview();
    await user.startLogin();
    const later = new Date(clock.getTime() + 60 * 60 * 1000);
    await deleteExpiredInstamartData(later);
    expect(await InstamartPreviewModel.countDocuments()).toBe(0);
    expect(await InstamartAuthStateModel.countDocuments()).toBe(0);
    expect(await InstamartConnectionModel.countDocuments()).toBe(2);

    await deleteInstamartUserData(user.id);
    expect(await InstamartConnectionModel.countDocuments({ userId: user.id })).toBe(0);
    expect(await InstamartConnectionModel.countDocuments({ userId: other.id })).toBe(1);
  });
});
