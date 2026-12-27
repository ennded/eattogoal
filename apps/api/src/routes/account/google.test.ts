import { generateKeyPairSync } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { OAuth2Client } from 'google-auth-library';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import pino from 'pino';
import request from 'supertest';
import { deletionInfoSchema } from '@eat2goal/shared';
import { createApp } from '../../app.js';
import { AccountDeletionModel } from '../../models/AccountDeletion.js';
import { DeletionChallengeModel } from '../../models/DeletionChallenge.js';
import { InstamartOrderModel } from '../../models/Instamart.js';
import { OtpModel } from '../../models/Otp.js';
import { ProfileModel } from '../../models/Profile.js';
import { UserModel } from '../../models/User.js';
import { MockGoalParser } from '../../services/goal/GoalParser.js';
import { RealGoogleVerifier } from '../../services/google/GoogleVerifier.js';
import { clearMongoCollections, startMongoMemory, stopMongoMemory } from '../../test/mongoMemory.js';

// Google login and delete account with Google. A mocked Google: tokens are signed with a key made here, and Google's own
// library checks them against it. So signature, audience, issuer and expiry are really checked. No network.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const WEB_ID = 'web-client.apps.googleusercontent.com';
const makeKey = () =>
  generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const google = makeKey();
const stranger = makeKey();

let app: Express;
let logLines: string[];
let sms: string[];
let googleDown: boolean;
let sentTokens: string[];

/** A Google ID token. `extra` changes any claim. */
function idToken(sub: string, extra: Record<string, unknown> = {}, key = google.privateKey): string {
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: 'https://accounts.google.com', aud: WEB_ID, sub, email: `${sub}@test.example.com`, iat: now, exp: now + 3600, ...extra };
  const token = jwt.sign(claims, key, { algorithm: 'RS256', keyid: 'test-key' });
  sentTokens.push(token);
  return token;
}

function makeApp(options: { google?: boolean } = {}) {
  const client = new OAuth2Client(WEB_ID);
  client.getFederatedSignonCertsAsync = async () => {
    if (googleDown) throw new Error('Failed to retrieve verification certificates: offline');
    return { certs: { 'test-key': google.publicKey }, format: 'PEM' } as never;
  };
  return createApp({
    webOrigin: 'http://localhost:5173',
    logger: pino({ level: 'trace' }, { write: (line: string) => void logLines.push(line) }),
    isProduction: false,
    jwtSecret: 'test-jwt-secret-32-characters-long!!',
    jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!',
    otpSecret: 'test-otp-secret-16c',
    smsProvider: { send: async (_phone, message) => void sms.push(message) },
    goalParser: new MockGoalParser(),
    googleVerifier: options.google === false ? undefined : new RealGoogleVerifier([WEB_ID], async () => client),
    healthEncryptionKey: 'a'.repeat(64),
  });
}

beforeAll(async () => {
  await startMongoMemory();
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
}, 300_000);
beforeEach(() => {
  logLines = [];
  sms = [];
  sentTokens = [];
  googleDown = false;
  app = makeApp();
});
afterEach(async () => {
  // Every test: no Google token, or part of one, may be in the logs.
  const log = logLines.join('\n');
  for (const token of sentTokens) for (const part of token.split('.')) expect(log).not.toContain(part);
  expect(log).not.toContain('delete-account-');
  await clearMongoCollections();
});
afterAll(stopMongoMemory);

type Response = { status: number; body: Json };
const post = (path: string, body: object = {}, bearer?: string): Promise<Response> => {
  const call = request(app).post(`/api/v1${path}`).set('X-Client', 'mobile');
  return (bearer ? call.set('Authorization', `Bearer ${bearer}`) : call).send(body) as unknown as Promise<Response>;
};
const expectError = (response: Response, status: number, code: string) =>
  expect([response.status, response.body.error?.code], JSON.stringify(response.body)).toEqual([status, code]);
const login = (token: string) => post('/auth/google', { idToken: token });
async function signedIn(sub: string) {
  const { status, body } = await login(idToken(sub));
  expect(status, JSON.stringify(body)).toBe(200);
  return { id: body.user.id as string, bearer: body.accessToken as string, refresh: body.refreshToken as string };
}
const start = async (bearer?: string): Promise<string> => {
  const { status, body } = await (bearer ? post('/account/deletion/google/start', {}, bearer) : post('/account/deletion/web/google/start'));
  expect(status, JSON.stringify(body)).toBe(200);
  return body.nonce;
};
const confirm = (token: string, bearer: string) => post('/account/deletion/google/confirm', { idToken: token }, bearer);
const confirmWeb = (token: string) => post('/account/deletion/web/google/confirm', { idToken: token });

describe('login with Google', () => {
  it('a new user gets an account and our own tokens. Found by the Google ID, and the email is not saved', async () => {
    const { status, body } = await login(idToken('g-1'));
    expect(status).toBe(200);
    expect(body.user).toMatchObject({ googleId: 'g-1', role: 'user' });
    expect(body.user.phone).toBeUndefined();
    expect((await post('/auth/refresh', { refreshToken: body.refreshToken })).status).toBe(200);
    expect(JSON.stringify(await UserModel.find().lean())).not.toContain('example.com');
  });

  it('a returning user gets the same account, also after the email changed. The same email with another ID is another user', async () => {
    const first = await signedIn('g-1');
    const again = await login(idToken('g-1', { email: 'new@test.example.com' }));
    expect(again.body.user.id).toBe(first.id);
    const other = await login(idToken('g-2', { email: 'new@test.example.com' }));
    expect(other.body.user.id).not.toBe(first.id);
  });

  it('two first logins at once make one account', async () => {
    const answers = await Promise.all([1, 2, 3, 4].map(() => login(idToken('g-1'))));
    expect(answers.map((a) => a.status)).toEqual([200, 200, 200, 200]);
    expect(await UserModel.countDocuments()).toBe(1);
  });

  it.each([
    ['wrong audience', () => idToken('g-1', { aud: 'other-app.apps.googleusercontent.com' })],
    ['expired', () => idToken('g-1', { iat: Math.floor(Date.now() / 1000) - 7200, exp: Math.floor(Date.now() / 1000) - 3600 })],
    ['wrong issuer', () => idToken('g-1', { iss: 'https://evil.example.com' })],
    ['signed by somebody else', () => idToken('g-1', {}, stranger.privateKey)],
    ['not a token', () => 'eyJub3QiOiJhIHRva2VuIn0'],
  ])('refuses a token: %s', async (_name, make) => {
    expectError(await login(make()), 401, 'INVALID_GOOGLE_TOKEN');
    expect(await UserModel.countDocuments()).toBe(0);
  });

  it('Google cannot be reached: says to try again, not that the token is wrong', async () => {
    googleDown = true;
    expectError(await login(idToken('g-1')), 503, 'GOOGLE_UNAVAILABLE');
    googleDown = false;
    expect((await login(idToken('g-1'))).status).toBe(200);
  });

  it('never joins a phone account and a Google account', async () => {
    const phone = '+919876543210';
    expect((await post('/auth/otp/send', { phone })).status).toBe(200);
    const byPhone = await post('/auth/otp/verify', { phone, code: sms[0]!.match(/\d{6}/)![0] });
    expect(byPhone.status).toBe(200);
    const byGoogle = await signedIn('g-1');
    expect(byGoogle.id).not.toBe(byPhone.body.user.id);
    expect(await UserModel.countDocuments()).toBe(2);
  });

  it('without a client ID Google is off, for login and deletion. Phone login works', async () => {
    const { bearer } = await signedIn('g-1');
    app = makeApp({ google: false });
    expectError(await login(idToken('g-1')), 503, 'GOOGLE_LOGIN_OFF');
    expectError(await post('/account/deletion/google/start', {}, bearer), 503, 'GOOGLE_LOGIN_OFF');
    expectError(await post('/account/deletion/web/google/start'), 503, 'GOOGLE_LOGIN_OFF');
    const info = await request(app).get('/api/v1/account/deletion').set('Authorization', `Bearer ${bearer}`);
    expect(info.body).toMatchObject({ available: false, method: 'google' });
    const phone = '+919876543211';
    await post('/auth/otp/send', { phone });
    expect((await post('/auth/otp/verify', { phone, code: sms[0]!.match(/\d{6}/)![0] })).status).toBe(200);
  });
});

describe('delete account in the app with Google', () => {
  it('the same Google account: deleted, logged out, and the next login is a new account', async () => {
    const me = await signedIn('g-1');
    const other = await signedIn('g-2');
    await ProfileModel.collection.insertMany([me, other].map(({ id }) => ({ userId: new mongoose.Types.ObjectId(id) })));
    const info = await request(app).get('/api/v1/account/deletion').set('Authorization', `Bearer ${me.bearer}`);
    expect(deletionInfoSchema.parse(info.body)).toEqual({ available: true, method: 'google', waitMessage: null, note: null });

    const done = await confirm(idToken('g-1', { nonce: await start(me.bearer) }), me.bearer);
    expect([done.status, done.body]).toEqual([200, { status: 'deleted', note: null }]);
    expect(await UserModel.findById(me.id)).toBeNull();
    expect(await UserModel.findById(other.id)).not.toBeNull();
    expect(await ProfileModel.countDocuments()).toBe(1);
    expect(await DeletionChallengeModel.countDocuments()).toBe(0);
    // Blocked: the old logins do nothing any more.
    expect((await post('/auth/refresh', { refreshToken: me.refresh })).status).toBe(401);
    expect((await request(app).get('/api/v1/profile').set('Authorization', `Bearer ${me.bearer}`)).status).toBe(401);
    expect((await signedIn('g-1')).id).not.toBe(me.id);
  });

  it('a different Google account deletes nothing: not this account, and not its own', async () => {
    const me = await signedIn('g-1');
    await signedIn('g-2');
    expectError(await confirm(idToken('g-2', { nonce: await start(me.bearer) }), me.bearer), 403, 'GOOGLE_ACCOUNT_MISMATCH');
    expect(await UserModel.countDocuments()).toBe(2);
    expect(await AccountDeletionModel.countDocuments()).toBe(0);
  });

  it('a challenge works once, also when it is sent twice at the same moment', async () => {
    const me = await signedIn('g-1');
    const nonce = await start(me.bearer);
    expectError(await confirm(idToken('g-2', { nonce }), me.bearer), 403, 'GOOGLE_ACCOUNT_MISMATCH');
    expectError(await confirm(idToken('g-1', { nonce }), me.bearer), 400, 'DELETION_CHALLENGE_USED');
    expect(await UserModel.countDocuments()).toBe(1);

    const second = await start(me.bearer);
    const answers = await Promise.all([1, 2, 3].map(() => confirm(idToken('g-2', { nonce: second }), me.bearer)));
    expect(answers.map((a) => a.body.error.code).sort()).toEqual(['DELETION_CHALLENGE_USED', 'DELETION_CHALLENGE_USED', 'GOOGLE_ACCOUNT_MISMATCH']);
  });

  it('refuses an old challenge, one of another user or of the web page, and a normal login token', async () => {
    const me = await signedIn('g-1');
    const other = await signedIn('g-2');
    const old = await start(me.bearer);
    await DeletionChallengeModel.updateMany({}, { expiresAt: new Date(Date.now() - 1000) });
    for (const nonce of [old, await start(other.bearer), await start(), 'delete-account-made-up', 'x', undefined]) {
      expectError(await confirm(idToken('g-1', nonce ? { nonce } : {}), me.bearer), 400, 'DELETION_CHALLENGE_USED');
    }
    expect(await UserModel.countDocuments()).toBe(2);
  });

  it('a token of a deletion cannot log in', async () => {
    const me = await signedIn('g-1');
    expectError(await login(idToken('g-1', { nonce: await start(me.bearer) })), 401, 'INVALID_GOOGLE_TOKEN');
  });

  it('a wrong audience or an expired token deletes nothing and does not use up the challenge', async () => {
    const me = await signedIn('g-1');
    const nonce = await start(me.bearer);
    expectError(await confirm(idToken('g-1', { nonce, aud: 'other' }), me.bearer), 400, 'INVALID_GOOGLE_TOKEN');
    expectError(await confirm(idToken('g-1', { nonce, iat: 1000, exp: 2000 }), me.bearer), 400, 'INVALID_GOOGLE_TOKEN');
    expect((await confirm(idToken('g-1', { nonce }), me.bearer)).status).toBe(200);
  });

  it('needs a login, and the challenge is saved only as a hash', async () => {
    expect((await post('/account/deletion/google/start')).status).toBe(401);
    const me = await signedIn('g-1');
    const nonce = await start(me.bearer);
    expect((await post('/account/deletion/google/confirm', { idToken: idToken('g-1', { nonce }) })).status).toBe(401);
    expect(JSON.stringify(await DeletionChallengeModel.find().lean())).not.toContain(nonce);
  });

  it('a phone account confirms with a code, never with Google', async () => {
    const phone = '+919876543212';
    await post('/auth/otp/send', { phone });
    const { body } = await post('/auth/otp/verify', { phone, code: sms[0]!.match(/\d{6}/)![0] });
    expectError(await post('/account/deletion/google/start', {}, body.accessToken), 409, 'DELETION_NEEDS_CODE');
    expectError(await confirm(idToken('g-1'), body.accessToken), 409, 'DELETION_NEEDS_CODE');
  });

  it('a Swiggy order in progress comes first', async () => {
    const me = await signedIn('g-1');
    const nonce = await start(me.bearer);
    await InstamartOrderModel.collection.insertOne({ userId: new mongoose.Types.ObjectId(me.id), status: 'unknown', startedAt: new Date(), sentAt: new Date() } as never);
    expectError(await post('/account/deletion/google/start', {}, me.bearer), 409, 'ORDER_IN_PROGRESS');
    expectError(await confirm(idToken('g-1', { nonce }), me.bearer), 409, 'ORDER_IN_PROGRESS');
    expect(await UserModel.countDocuments()).toBe(1);
  });
});

describe('delete account on the web page with Google', () => {
  it('deletes the account of the chosen Google account, once', async () => {
    const me = await signedIn('g-1');
    await signedIn('g-2');
    const token = idToken('g-1', { nonce: await start() });
    expect((await confirmWeb(token)).body).toEqual({ status: 'deleted', note: null });
    expect(await UserModel.findById(me.id)).toBeNull();
    expect(await UserModel.countDocuments()).toBe(1);
    // The same token again must not delete a new account of the same person.
    const back = await signedIn('g-1');
    expectError(await confirmWeb(token), 400, 'DELETION_CHALLENGE_USED');
    expect(await UserModel.findById(back.id)).not.toBeNull();
  });

  it('says so when the Google account has no Eat2Goal account', async () => {
    await signedIn('g-1');
    expectError(await confirmWeb(idToken('g-3', { nonce: await start() })), 404, 'NO_ACCOUNT');
    expect(await UserModel.countDocuments()).toBe(1);
  });

  it('refuses a login token, and a challenge of the app', async () => {
    const me = await signedIn('g-1');
    expectError(await confirmWeb(idToken('g-1')), 400, 'DELETION_CHALLENGE_USED');
    expectError(await confirmWeb(idToken('g-1', { nonce: await start(me.bearer) })), 400, 'DELETION_CHALLENGE_USED');
    expect(await UserModel.countDocuments()).toBe(1);
  });

  it('a phone code still works there, and sends no Google challenge', async () => {
    const phone = '+919876543213';
    await UserModel.create({ phone, role: 'user', tokenVersion: 0 });
    await post('/account/deletion/web/otp', { phone });
    expect(await OtpModel.countDocuments()).toBe(1);
    expect((await post('/account/deletion/web/confirm', { phone, code: sms[0]!.match(/\d{6}/)![0] })).body.status).toBe('deleted');
    expect(await UserModel.countDocuments()).toBe(0);
  });
});
