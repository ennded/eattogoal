import pino from 'pino';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { publicConfigSchema } from '@eat2goal/shared';
import { createApp, type AppOptions } from '../app.js';
import { RATE_LIMIT_MAX_REQUESTS } from '../config/constants.js';
import { OtpModel } from '../models/Otp.js';
import { UserModel } from '../models/User.js';
import { MockGoalParser } from '../services/goal/GoalParser.js';
import { MockGoogleVerifier } from '../services/google/GoogleVerifier.js';
import { clearMongoCollections, startMongoMemory, stopMongoMemory } from '../test/mongoMemory.js';
import { signAccessToken } from './auth/jwtUtils.js';

// What works when a login method, or the typed goal, is off.

const jwtSecret = 'test-jwt-secret-32-characters-long!!';
const PHONE = '+919900000011';
const sms: string[] = [];
const smsProvider = { send: async (_phone: string, message: string) => void sms.push(message) };
const googleVerifier = new MockGoogleVerifier();

const makeApp = (options: Partial<AppOptions>) =>
  createApp({
    webOrigin: 'http://localhost:5173', logger: pino({ level: 'silent' }), isProduction: false, jwtSecret,
    jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!', otpSecret: 'test-otp-secret-16c', healthEncryptionKey: 'a'.repeat(64), ...options,
  });
const api = (app: ReturnType<typeof makeApp>, method: 'get' | 'post', path: string, body?: object, token = '') =>
  request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`).send(body);
const tokenOf = async (login: { phone?: string; googleId?: string }, role: 'user' | 'admin' = 'user') =>
  signAccessToken((await UserModel.create({ ...login, role }))._id.toString(), role, jwtSecret);

beforeAll(startMongoMemory, 300_000);
afterEach(async () => {
  sms.length = 0;
  await clearMongoCollections();
});
afterAll(stopMongoMemory);

describe('GET /config', () => {
  it.each([
    [{ smsProvider, googleVerifier }, { phone: true, google: true }], [{ googleVerifier }, { phone: false, google: true }],
    [{ smsProvider }, { phone: true, google: false }], [{}, { phone: false, google: false }],
  ])('needs no login, and says only which methods are on (%#)', async (options, login) => {
    const res = await request(makeApp(options)).get('/api/v1/config');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ login });
    expect(publicConfigSchema.parse(res.body)).toEqual({ login });
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('has the normal rate limit', async () => {
    const server = makeApp({ googleVerifier }).listen(0);
    for (let i = 0; i < RATE_LIMIT_MAX_REQUESTS; i++) expect((await request(server).get('/api/v1/config')).status).toBe(200);
    expect((await request(server).get('/api/v1/config')).status).toBe(429);
    server.close();
  });
});

describe('phone login off', () => {
  it('login codes: a clear 403, and nothing is sent or saved', async () => {
    const app = makeApp({ googleVerifier });
    for (const [path, body] of [['/auth/otp/send', { phone: PHONE }], ['/auth/otp/verify', { phone: PHONE, code: '123456' }], ['/auth/otp/send', {}]] as const) {
      const res = await api(app, 'post', path, body);
      expect(res.status).toBe(403);
      expect(res.body).toEqual({ error: { code: 'PHONE_LOGIN_OFF', message: 'Phone login is not available. Please use Google.' } });
    }
    expect(await OtpModel.countDocuments()).toBe(0);
    expect(await UserModel.countDocuments()).toBe(0);
  });

  it('Google login works', async () => {
    const res = await api(makeApp({ googleVerifier }), 'post', '/auth/google', { idToken: 'g-1' });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ googleId: 'g-1', role: 'user' });
  });

  it('delete account: no codes. A Google account can still be deleted, a phone account is told that it cannot now', async () => {
    const app = makeApp({ googleVerifier });
    const [phone, google] = [await tokenOf({ phone: PHONE }), await tokenOf({ googleId: 'g-1' })];
    expect((await api(app, 'get', '/account/deletion', undefined, phone)).body).toMatchObject({ available: false, method: 'phone' });
    expect((await api(app, 'get', '/account/deletion', undefined, google)).body).toMatchObject({ available: true, method: 'google' });
    for (const path of ['/account/deletion/otp', '/account/deletion/confirm', '/account/deletion/web/otp', '/account/deletion/web/confirm']) {
      const res = await api(app, 'post', path, { phone: PHONE, code: '123456' }, phone);
      expect([path, res.status, res.body.error.code]).toEqual([path, 403, 'PHONE_LOGIN_OFF']);
    }
    expect(await UserModel.countDocuments()).toBe(2);
  });
});

it('phone login on: a code is sent', async () => {
  expect((await api(makeApp({ smsProvider }), 'post', '/auth/otp/send', { phone: PHONE })).status).toBe(200);
  expect(sms).toHaveLength(1);
});

describe('typed goal', () => {
  it('off: a clear 403 without a parser. On: an answer', async () => {
    const token = await tokenOf({ googleId: 'g-1' });
    const ask = (options: Partial<AppOptions>) => api(makeApp(options), 'post', '/profile/custom-goal', { text: 'lose weight' }, token);
    const off = await ask({});
    expect(off.status).toBe(403);
    expect(off.body.error.code).toBe('CUSTOM_GOAL_OFF');
    expect((await ask({ goalParser: new MockGoalParser() })).status).toBe(200);
  });
});

it('admin routes refuse a normal Google user, and let in a Google admin', async () => {
  const app = makeApp({ googleVerifier });
  const login = async () => (await api(app, 'post', '/auth/google', { idToken: 'g-1' })).body.accessToken as string;
  const user = await login();
  for (const path of ['/admin/foods', '/admin/recipes', '/admin/prices']) expect((await api(app, 'get', path, undefined, user)).status).toBe(403);
  await UserModel.updateOne({ googleId: 'g-1' }, { role: 'admin' });
  expect((await api(app, 'get', '/admin/foods', undefined, await login())).status).toBe(200);
});
