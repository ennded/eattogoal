import { EventEmitter } from 'node:events';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import mongoose, { Types } from 'mongoose';
import pino from 'pino';
import request from 'supertest';
import { deletionInfoSchema, deletionResultSchema } from '@eat2goal/shared';
import { createApp } from '../../app.js';
import { AccountDeletionModel } from '../../models/AccountDeletion.js';
import { InstamartConnectionModel, InstamartOrderModel } from '../../models/Instamart.js';
import { MealPlanModel } from '../../models/MealPlan.js';
import { OtpModel, OtpQuotaModel, OtpSendModel } from '../../models/Otp.js';
import { ProfileModel } from '../../models/Profile.js';
import { UserModel } from '../../models/User.js';
import { keepDeletionsGoing, RECHECK_AFTER_MS, STUCK_ORDER_MS, type AccountDeletion } from '../../services/account/deleteAccount.js';
import { BY_USER_ID } from '../../services/account/userData.js';
import { encrypt } from '../../services/encryption.js';
import { MockGoalParser } from '../../services/goal/GoalParser.js';
import { MockGoogleVerifier } from '../../services/google/GoogleVerifier.js';
import { InstamartCheckout } from '../../services/instamart/checkout.js';
import { MockInstamartClient } from '../../services/instamart/mockClient.js';
import { clearMongoCollections, startMongoMemory, stopMongoMemory } from '../../test/mongoMemory.js';
import { signAccessToken } from '../auth/jwtUtils.js';

// Delete account, in a throw-away in-memory database. Mock users, mock SMS and a mock Swiggy only.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const JWT_SECRET = 'test-jwt-secret-32-characters-long!!';
const TOKEN_KEY = 'b'.repeat(64);
const HOUR = 60 * 60 * 1000;

let clock: Date;
let app: Express;
let swiggy: MockInstamartClient;
let logLines: string[];
let sms: { phone: string; message: string }[];
let smsDown: boolean;
let phones = 0;

function makeApp(options: { instamart?: boolean; nodeEnv?: 'development' | 'production' } = {}) {
  return createApp({
    webOrigin: 'http://localhost:5173',
    logger: pino({ level: 'info' }, { write: (line: string) => void logLines.push(line) }),
    isProduction: false,
    jwtSecret: JWT_SECRET,
    jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!',
    otpSecret: 'test-otp-secret-16c',
    smsProvider: {
      exposesOtpInDev: true,
      send: async (phone, message) => {
        if (smsDown) throw new Error('SMS is down');
        sms.push({ phone, message });
      },
    },
    goalParser: new MockGoalParser(),
    googleVerifier: new MockGoogleVerifier(),
    healthEncryptionKey: 'a'.repeat(64),
    nodeEnv: options.nodeEnv,
    devOtpInResponse: true,
    now: () => clock,
    instamart:
      options.instamart === false
        ? undefined
        : { client: swiggy, tokenKey: TOKEN_KEY, redirectUri: 'http://localhost:4000/cb', now: () => clock, checkoutEnabled: true },
  });
}

beforeAll(async () => {
  await startMongoMemory();
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
}, 300_000);
beforeEach(() => {
  clock = new Date();
  swiggy = new MockInstamartClient();
  logLines = [];
  sms = [];
  smsDown = false;
  app = makeApp();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await clearMongoCollections();
});
afterAll(stopMongoMemory);

const deletion = () => app.locals.accountDeletion as AccountDeletion;
const post = (path: string, body: object = {}) => request(app).post(`/api/v1${path}`).send(body);
const newPhone = () => `+91770${String(++phones).padStart(7, '0')}`;
const lastCode = (phone: string) => sms.filter((s) => s.phone === phone).at(-1)!.message.match(/\d{6}/)![0];
const expectError = (response: { status: number; body: Json }, status: number, code: string) =>
  expect([response.status, response.body.error?.code], JSON.stringify(response.body)).toEqual([status, code]);

/** A mock user with one row in every collection that holds user data. */
async function fullUser(phone: string | undefined = newPhone()) {
  const user = await UserModel.create({ ...(phone ? { phone } : { googleId: `google-${++phones}` }), role: 'user', tokenVersion: 0 });
  const id = user._id.toString();
  for (const { modelName } of BY_USER_ID) {
    await mongoose.models[modelName]!.collection.insertOne({
      userId: user._id,
      // Unique fields of some collections, and what the Swiggy ones need.
      jti: id,
      stateHash: id,
      completeCodeHash: id,
      accessTokenEnc: encrypt(`swiggy-token-of-${id}`, TOKEN_KEY),
      expiresAt: new Date(clock.getTime() + 24 * HOUR),
      ...(modelName === 'InstamartOrder' ? { status: 'placed', startedAt: clock } : {}),
      ...(modelName === 'MealPlan' ? { status: 'draft' } : {}),
    } as never);
  }
  const token = signAccessToken(id, 'user', JWT_SECRET);
  const call = (method: 'get' | 'post' | 'put', path: string, body?: object) => {
    const r = request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`).set('X-Client', 'mobile');
    return body ? r.send(body) : r;
  };
  return {
    id,
    phone,
    call,
    /** Asks for a code and confirms with it. */
    remove: async () => {
      const sent = await call('post', '/account/deletion/otp');
      expect(sent.status, JSON.stringify(sent.body)).toBe(200);
      return call('post', '/account/deletion/confirm', { code: lastCode(phone) });
    },
  };
}

/** Every row of the whole database that mentions this text, by collection. */
async function rowsWith(text: string): Promise<string[]> {
  const found: string[] = [];
  for (const collection of await mongoose.connection.db!.collections()) {
    for (const row of await collection.find().toArray()) if (JSON.stringify(row).includes(text)) found.push(collection.collectionName);
  }
  return found.sort();
}
const order = (userId: string, extra: object = {}) =>
  InstamartOrderModel.collection.insertOne({
    userId: new Types.ObjectId(userId),
    previewId: new Types.ObjectId(),
    status: 'unknown',
    payment: 'cash',
    orderIds: [],
    beforeOrderIds: [],
    startedAt: clock,
    sentAt: clock,
    holdUntil: new Date(clock.getTime() + HOUR / 4),
    expiresAt: new Date(clock.getTime() + 30 * 24 * HOUR),
    ...extra,
  } as never);

describe('delete account from the app', () => {
  it('deletes everything of this user and nothing of another user', async () => {
    const asha = await fullUser();
    const ravi = await fullUser();
    const raviRows = await rowsWith(ravi.id);
    expect(raviRows).toHaveLength(BY_USER_ID.length + 1);
    expect(raviRows).toContain('owndishes');

    const info = await asha.call('get', '/account/deletion');
    expect(deletionInfoSchema.parse(info.body)).toEqual({ available: true, method: 'phone', waitMessage: null, note: null });
    const done = await asha.remove();
    expect(done.status).toBe(200);
    expect(deletionResultSchema.parse(done.body)).toEqual({ status: 'deleted', note: null });

    // Only the random id that blocks old logins. The phone number is nowhere.
    expect(await rowsWith(asha.id)).toEqual(['accountdeletions']);
    expect(await rowsWith(asha.phone)).toEqual([]);
    expect(Object.keys((await AccountDeletionModel.findById(asha.id).lean())!).sort()).toEqual(['__v', '_id', 'since', 'state']);
    expect(await rowsWith(ravi.id)).toEqual(raviRows);
    expect((await ravi.call('get', '/account/deletion')).status).toBe(200);
  });

  it('ends the Swiggy sessions, and still deletes when Swiggy does not answer', async () => {
    const asha = await fullUser();
    await asha.remove();
    // The connection, and a login that was not finished.
    expect(swiggy.calls.filter((c) => c.name === 'logout')).toHaveLength(2);

    const ravi = await fullUser();
    vi.spyOn(swiggy, 'logout').mockRejectedValue(new Error('down'));
    expect((await ravi.remove()).body.status).toBe('deleted');
    expect(await InstamartConnectionModel.countDocuments()).toBe(0);
  });

  it('works when Instamart is off', async () => {
    app = makeApp({ instamart: false });
    const user = await fullUser();
    expect((await user.remove()).body.status).toBe('deleted');
    expect(await rowsWith(user.id)).toEqual(['accountdeletions']);
  });

  it('logs out every device: old app, web and access logins all stop working', async () => {
    const phone = newPhone();
    const login = async (mobile: boolean) => {
      await post('/auth/otp/send', { phone });
      const r = request(app).post('/api/v1/auth/otp/verify');
      if (mobile) r.set('X-Client', 'mobile');
      return r.send({ phone, code: lastCode(phone) });
    };
    const app1 = await login(true);
    const web = await login(false);
    const cookie = String(web.headers['set-cookie']).split(';')[0]!;
    const bearer = { Authorization: `Bearer ${app1.body.accessToken}` };
    await request(app).post('/api/v1/account/deletion/otp').set(bearer);
    const done = await request(app).post('/api/v1/account/deletion/confirm').set(bearer).send({ code: lastCode(phone) });
    expect(done.body.status).toBe('deleted');

    // The access token itself is still valid for minutes. It must not make a new profile.
    const goals = { mainGoal: 'eat_healthy', addOns: [] };
    expectError(await request(app).put('/api/v1/profile/goals').set(bearer).send(goals), 401, 'UNAUTHORIZED');
    expect(await ProfileModel.countDocuments()).toBe(0);
    expectError(await request(app).post('/api/v1/auth/refresh').set('X-Client', 'mobile').send({ refreshToken: app1.body.refreshToken }), 401, 'UNAUTHORIZED');
    expectError(await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie), 401, 'UNAUTHORIZED');

    // The same number can start again, as a new and empty account.
    const again = await login(true);
    expect(again.status).toBe(200);
    expect(again.body.user.id).not.toBe(app1.body.user.id);
  });

  it('needs a login and the right code. A wrong code deletes nothing', async () => {
    expectError(await post('/account/deletion/otp'), 401, 'UNAUTHORIZED');
    expectError(await post('/account/deletion/confirm', { code: '123456' }), 401, 'UNAUTHORIZED');
    const user = await fullUser();
    expectError(await user.call('post', '/account/deletion/confirm', { code: '123456' }), 400, 'OTP_EXPIRED');
    await user.call('post', '/account/deletion/otp');
    const wrong = lastCode(user.phone) === '111111' ? '222222' : '111111';
    expectError(await user.call('post', '/account/deletion/confirm', { code: wrong }), 400, 'OTP_WRONG');
    expect(await rowsWith(user.id)).toHaveLength(BY_USER_ID.length + 1);
    expect(await AccountDeletionModel.countDocuments()).toBe(0);
  });

  it('a login code cannot delete, a delete code cannot log in, and the SMS says what it is for', async () => {
    const user = await fullUser();
    await post('/auth/otp/send', { phone: user.phone });
    const loginCode = lastCode(user.phone);
    expectError(await user.call('post', '/account/deletion/confirm', { code: loginCode }), 400, 'OTP_EXPIRED');
    await OtpSendModel.deleteMany({}); // a minute later
    await user.call('post', '/account/deletion/otp');
    expect(sms.at(-1)!.message).toMatch(/DELETE your Eat2Goal account for ever/);
    const deleteCode = lastCode(user.phone);
    await OtpModel.deleteMany({ purpose: 'login' });
    expectError(await post('/auth/otp/verify', { phone: user.phone, code: deleteCode }), 400, 'OTP_EXPIRED');
    expect((await user.call('post', '/account/deletion/confirm', { code: deleteCode })).body.status).toBe('deleted');
  });

  it('many wrong codes at once cannot pass the limit of 5', async () => {
    const user = await fullUser();
    await user.call('post', '/account/deletion/otp');
    const right = lastCode(user.phone);
    const tries = Array.from({ length: 12 }, (_, i) => String(100_000 + i)).filter((code) => code !== right);
    const answers = await Promise.all(tries.map((code) => user.call('post', '/account/deletion/confirm', { code })));
    expect(answers.filter((a) => a.body.error.code === 'OTP_WRONG').length).toBeLessThanOrEqual(5);
    expect((await user.call('post', '/account/deletion/confirm', { code: right })).status).toBe(400);
  });

  it('a Google-only account is told to use Google, and gets no code', async () => {
    const user = await UserModel.create({ googleId: 'google-only', role: 'user', tokenVersion: 0 });
    const bearer = { Authorization: `Bearer ${signAccessToken(user._id.toString(), 'user', JWT_SECRET)}` };
    expect((await request(app).get('/api/v1/account/deletion').set(bearer)).body).toMatchObject({ available: true, method: 'google' });
    const refused = await request(app).post('/api/v1/account/deletion/otp').set(bearer);
    expectError(refused, 409, 'DELETION_NEEDS_GOOGLE');
    expect(sms).toEqual([]);
    expect(await UserModel.countDocuments()).toBe(1);
  });

  it('nothing private is logged: no phone, code or token', async () => {
    const user = await fullUser();
    vi.spyOn(MealPlanModel, 'deleteMany').mockRejectedValueOnce(new Error(`failed for ${user.phone}`));
    const first = await user.remove();
    await post('/account/deletion/retry', { retryToken: first.body.retryToken });
    const logs = logLines.join('\n');
    expect(logs).toContain('Account deletion not finished');
    for (const secret of [user.phone, lastCode(user.phone), first.body.retryToken]) expect(logs).not.toContain(secret);
  });
});

describe('a deletion that fails halfway (rule 5)', () => {
  /** A user whose plans could not be deleted. */
  async function halfDeleted() {
    const user = await fullUser();
    const spy = vi.spyOn(MealPlanModel, 'deleteMany').mockRejectedValue(new Error('database gone'));
    const answer = await user.remove();
    expect(answer.status).toBe(202);
    expect(deletionResultSchema.parse(answer.body).status).toBe('deleting');
    return { ...user, answer, retryToken: answer.body.retryToken as string, works: () => spy.mockRestore() };
  }
  const gone = async (id: string) => expect(await rowsWith(id)).toEqual(['accountdeletions']);

  it('the account stays closed, and trying again needs no new code', async () => {
    const user = await halfDeleted();
    expectError(await user.call('get', '/profile'), 401, 'UNAUTHORIZED');
    // Still failing: says so again.
    expect((await post('/account/deletion/retry', { retryToken: user.retryToken })).status).toBe(202);
    user.works();
    const again = await post('/account/deletion/retry', { retryToken: user.retryToken });
    expect([again.status, again.body]).toEqual([200, { status: 'deleted', note: null }]);
    await gone(user.id);
    // Also when the last answer was lost.
    expect((await post('/account/deletion/retry', { retryToken: user.retryToken })).body.status).toBe('deleted');
  });

  it('goes on when the server starts', async () => {
    const user = await halfDeleted();
    user.works();
    const connection = Object.assign(new EventEmitter(), { readyState: 0 });
    const finished = vi.spyOn(deletion(), 'resumeAll');
    const stop = keepDeletionsGoing(deletion(), connection);
    expect(finished).not.toHaveBeenCalled();
    connection.readyState = 1;
    connection.emit('connected');
    expect(finished).toHaveBeenCalledTimes(1);
    await finished.mock.results[0]!.value;
    stop();
    await gone(user.id);
  });

  it('goes on when the user logs in again, who then has a new account', async () => {
    const user = await halfDeleted();
    await post('/auth/otp/send', { phone: user.phone });
    expectError(await post('/auth/otp/verify', { phone: user.phone, code: lastCode(user.phone) }), 503, 'DELETION_UNFINISHED');
    user.works();
    await post('/auth/otp/send', { phone: user.phone });
    const login = await post('/auth/otp/verify', { phone: user.phone, code: lastCode(user.phone) });
    expect(login.status).toBe(200);
    expect(login.body.user.id).not.toBe(user.id);
    await gone(user.id);
  });

  it('one deletion that keeps failing does not stop the others', async () => {
    const [a, b] = [await fullUser(), await fullUser()];
    for (const { id } of [a, b]) await AccountDeletionModel.create({ _id: id, state: 'deleting', since: clock });
    const real = MealPlanModel.deleteMany.bind(MealPlanModel) as Json;
    vi.spyOn(MealPlanModel, 'deleteMany').mockImplementation(((filter: Json) => (String(filter.userId) === a.id ? Promise.reject(new Error('x')) : real(filter))) as Json);
    await deletion().resumeAll();
    expect((await AccountDeletionModel.findById(a.id).lean())!.state).toBe('deleting');
    await gone(b.id);
  });

  it('a request that was still running cannot leave data behind: it is looked at once more', async () => {
    const user = await fullUser();
    await user.remove();
    await ProfileModel.collection.insertOne({ userId: new Types.ObjectId(user.id) } as never);
    await deletion().resumeAll();
    expect(await ProfileModel.countDocuments()).toBe(1); // too early
    clock = new Date(clock.getTime() + RECHECK_AFTER_MS);
    await deletion().resumeAll();
    expect(await ProfileModel.countDocuments()).toBe(0);
    const row = (await AccountDeletionModel.findById(user.id).lean())!;
    expect(row.state).toBe('done');
    expect(row.expiresAt!.getTime() - clock.getTime()).toBe(24 * HOUR);
  });

  it('a retry token is not a login, and a login or a made-up token is not a retry token', async () => {
    const user = await halfDeleted();
    expectError(await request(app).get('/api/v1/profile').set('Authorization', `Bearer ${user.retryToken}`), 401, 'UNAUTHORIZED');
    const other = await fullUser();
    for (const retryToken of ['made-up', signAccessToken(other.id, 'user', JWT_SECRET)]) {
      expectError(await post('/account/deletion/retry', { retryToken }), 401, 'UNAUTHORIZED');
    }
    expect(await rowsWith(other.id)).toHaveLength(BY_USER_ID.length + 1);
  });
});

describe('a Swiggy order in progress (rule 6)', () => {
  it.each(['placing', 'awaiting_payment', 'unknown'])('"%s": asks to wait, sends no code and deletes nothing', async (status) => {
    const user = await fullUser();
    await order(user.id, { status, active: true });
    expect((await user.call('get', '/account/deletion')).body.waitMessage).toMatch(/order in progress.*24 hours/);
    expectError(await user.call('post', '/account/deletion/otp'), 409, 'ORDER_IN_PROGRESS');
    expect(sms).toEqual([]);
    expect(await UserModel.countDocuments()).toBe(1);
  });

  it('an order placed after the code was sent: nothing is deleted and the account works again', async () => {
    const user = await fullUser();
    await user.call('post', '/account/deletion/otp');
    await order(user.id, { active: true });
    expectError(await user.call('post', '/account/deletion/confirm', { code: lastCode(user.phone) }), 409, 'ORDER_IN_PROGRESS');
    expect(await AccountDeletionModel.countDocuments()).toBe(0);
    expect((await user.call('get', '/account/deletion')).status).toBe(200);
    expect(await rowsWith(user.id)).toHaveLength(BY_USER_ID.length + 2);
  });

  it('after 24 hours an unknown or stuck order does not block, and a clear note says to check Swiggy', async () => {
    for (const status of ['unknown', 'placing', 'awaiting_payment']) {
      const user = await fullUser();
      await order(user.id, { status, startedAt: new Date(clock.getTime() - STUCK_ORDER_MS + 60_000) });
      expect((await user.call('get', '/account/deletion')).body.waitMessage).not.toBeNull();
      clock = new Date(clock.getTime() + 60_000);
      const info = (await user.call('get', '/account/deletion')).body;
      expect(info).toMatchObject({ waitMessage: null, note: expect.stringMatching(/does not cancel it.*Swiggy app/) });
      expect((await user.remove()).body).toEqual({ status: 'deleted', note: info.note });
    }
  });

  it('finished orders, and one that was never sent, do not block and need no note', async () => {
    const user = await fullUser();
    for (const status of ['placed', 'failed', 'cancelled', 'cart_changed']) await order(user.id, { status });
    await order(user.id, { status: 'placing', sentAt: undefined, startedAt: new Date(clock.getTime() - 3 * 60_000) });
    expect((await user.call('get', '/account/deletion')).body).toEqual({ available: true, method: 'phone', waitMessage: null, note: null });
  });

  it('asks Swiggy first: an order that is finished by now does not block', async () => {
    const user = await fullUser();
    const { insertedId } = await order(user.id, { active: true });
    const asked = vi.spyOn(InstamartCheckout.prototype, 'order').mockImplementation((async () => {
      await InstamartOrderModel.updateOne({ _id: insertedId }, { $set: { status: 'placed' }, $unset: { active: 1 } });
    }) as never);
    expect((await user.call('get', '/account/deletion')).body.waitMessage).toBeNull();
    expect(asked).toHaveBeenCalledWith(user.id, insertedId.toString());
  });

  it('a check that was cut off: at the next login an open order opens the account again', async () => {
    const user = await fullUser();
    await order(user.id, { active: true });
    await AccountDeletionModel.create({ _id: user.id, state: 'checking', since: clock });
    await post('/auth/otp/send', { phone: user.phone });
    const login = await post('/auth/otp/verify', { phone: user.phone, code: lastCode(user.phone) });
    expect([login.status, login.body.user?.id]).toEqual([200, user.id]);
    expect(await AccountDeletionModel.countDocuments()).toBe(0);
  });
});

describe('code limits (rule 7)', () => {
  const minuteLater = () => OtpSendModel.deleteMany({});

  it('one phone number gets 8 codes an hour, login and deletion together, from any IP or login', async () => {
    const user = await fullUser();
    for (let i = 0; i < 8; i++) {
      const path = ['/auth/otp/send', '/account/deletion/web/otp'][i % 3];
      const sent = path ? await post(path, { phone: user.phone }) : await user.call('post', '/account/deletion/otp');
      expect(sent.status).toBe(200);
      await minuteLater();
    }
    for (const refused of [
      await post('/auth/otp/send', { phone: user.phone }),
      await post('/account/deletion/web/otp', { phone: user.phone }),
      await user.call('post', '/account/deletion/otp'),
    ]) {
      expectError(refused, 429, 'RATE_LIMITED');
      expect(refused.body.error.details.retryAfterSeconds).toBeGreaterThan(3500);
    }
    expect(sms).toHaveLength(8);
    // Another number is not affected, and after the hour this one works again.
    expect((await post('/auth/otp/send', { phone: newPhone() })).status).toBe(200);
    await OtpQuotaModel.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1) } });
    expect((await post('/auth/otp/send', { phone: user.phone })).status).toBe(200);
  });

  it('the count does not hold the phone number, and deleting an account does not reset it', async () => {
    const user = await fullUser();
    await user.remove();
    const rows = await OtpQuotaModel.find().lean();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ _id: expect.stringMatching(/^[0-9a-f]{64}$/), count: 1 });
  });

  it('60 seconds between codes, also between login and deletion. A code that was not sent is not counted', async () => {
    const phone = newPhone();
    smsDown = true;
    expect((await post('/account/deletion/web/otp', { phone })).status).toBe(500);
    smsDown = false;
    expect((await post('/account/deletion/web/otp', { phone })).status).toBe(200);
    expectError(await post('/auth/otp/send', { phone }), 429, 'TOO_MANY_REQUESTS');
    expect((await OtpQuotaModel.findOne().lean())!.count).toBe(1);
  });

  it('one IP address: 100 requests, login and deletion together, also when signed in', async () => {
    const user = await fullUser();
    const answers: number[] = [];
    for (let i = 0; i < 101; i++) answers.push((await user.call('post', i % 2 ? '/account/deletion/confirm' : '/auth/otp/verify', {})).status);
    expect(answers.slice(0, 100)).not.toContain(429);
    expect(answers[100]).toBe(429);
    expect((await post('/account/deletion/web/otp', { phone: newPhone() })).status).toBe(429);
    // Reading the screen is counted for the user, not for the IP.
    expect((await user.call('get', '/account/deletion')).status).toBe(200);
  });
});

describe('the public web page (rule 8)', () => {
  it('gives the same answers with and without an account', async () => {
    const user = await fullUser();
    const run = async (phone: string) => {
      const steps: unknown[] = [];
      const keep = ({ status, body }: { status: number; body: Json }) => steps.push([status, JSON.parse(JSON.stringify(body, (k, v) => (k === 'message' ? String(v).replace(/\d+/g, 'N') : k === 'retryAfterSeconds' ? 0 : v)))]);
      keep(await post('/account/deletion/web/otp', { phone }));
      keep(await post('/account/deletion/web/otp', { phone }));
      const code = lastCode(phone);
      keep(await post('/account/deletion/web/confirm', { phone, code: code === '111111' ? '222222' : '111111' }));
      keep(await post('/account/deletion/web/confirm', { phone, code }));
      keep(await post('/account/deletion/web/confirm', { phone, code }));
      return steps;
    };
    const stranger = newPhone();
    const withAccount = await run(user.phone);
    expect(withAccount).toEqual(await run(stranger));
    expect(withAccount[3]).toEqual([200, { status: 'deleted', note: null }]);
    // The same SMS goes to both, so the time it takes is the same too.
    expect(sms.map((s) => s.message.replace(/\d{6}/, ''))[0]).toBe(sms.map((s) => s.message.replace(/\d{6}/, ''))[1]);
    expect(await rowsWith(user.id)).toEqual(['accountdeletions']);
    expect(await UserModel.countDocuments()).toBe(0);
  });

  it('retry works there too, and an open order is only told after the right code', async () => {
    const user = await fullUser();
    await order(user.id, { active: true });
    expect((await post('/account/deletion/web/otp', { phone: user.phone })).status).toBe(200);
    expectError(await post('/account/deletion/web/confirm', { phone: user.phone, code: lastCode(user.phone) }), 409, 'ORDER_IN_PROGRESS');
    await InstamartOrderModel.updateMany({}, { $set: { status: 'placed' }, $unset: { active: 1 } });
    await post('/account/deletion/web/otp', { phone: user.phone });
    vi.spyOn(MealPlanModel, 'deleteMany').mockRejectedValueOnce(new Error('x'));
    const first = await post('/account/deletion/web/confirm', { phone: user.phone, code: lastCode(user.phone) });
    expect(first.status).toBe(202);
    expect((await post('/account/deletion/retry', { retryToken: first.body.retryToken })).body.status).toBe('deleted');
  });

  it('the dev code is in the answer in development only', async () => {
    for (const [nodeEnv, shown] of [['development', true], ['production', false]] as const) {
      app = makeApp({ nodeEnv });
      expect('devOtp' in (await post('/account/deletion/web/otp', { phone: newPhone() })).body).toBe(shown);
    }
  });
});
