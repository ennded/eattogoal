import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { createApp } from '../../app.js';
import { OtpModel } from '../../models/Otp.js';
import { UserModel } from '../../models/User.js';
import { RefreshSessionModel } from '../../models/RefreshSession.js';
import { clearMongoCollections, startMongoMemory, stopMongoMemory } from '../../test/mongoMemory.js';
import { ConsoleSmsProvider } from '../../services/sms/SmsProvider.js';
import { MockGoalParser } from '../../services/goal/GoalParser.js';
import { RealGoogleVerifier, type GoogleIdTokenClient, type GoogleVerifier } from '../../services/google/GoogleVerifier.js';
import { hashOtp } from './otpUtils.js';
import { signRefreshToken } from './jwtUtils.js';

const JWT_SECRET = 'test-jwt-secret-32-characters-long!!';
const JWT_REFRESH_SECRET = 'test-refresh-secret-32-chars-long!!';
const OTP_SECRET = 'test-otp-secret-16c';

const WEB_CLIENT_ID = 'web-client.apps.googleusercontent.com';
const ANDROID_CLIENT_ID = 'android-client.apps.googleusercontent.com';

/** Fake Google client. Like google-auth-library, it rejects tokens whose audience is not in the allowed list. */
const fakeGoogleClient: GoogleIdTokenClient = {
  async verifyIdToken({ idToken, audience }) {
    // Test token format: "<audience>|<google sub>"
    const [aud, sub] = idToken.split('|');
    const allowed = Array.isArray(audience) ? audience : [audience];
    if (!aud || !allowed.includes(aud)) {
      throw new Error('Wrong recipient, payload audience != requiredAudience');
    }
    return { getPayload: () => ({ sub, email: `${sub}@test.example.com` }) };
  },
};

function buildTestApp(opts?: { logger?: pino.Logger; googleVerifier?: GoogleVerifier }) {
  return createApp({
    webOrigin: 'http://localhost:5173',
    logger: opts?.logger ?? pino({ level: 'silent' }),
    isProduction: false,
    jwtSecret: JWT_SECRET,
    jwtRefreshSecret: JWT_REFRESH_SECRET,
    otpSecret: OTP_SECRET,
    smsProvider: new ConsoleSmsProvider(),
    goalParser: new MockGoalParser(),
    googleVerifier:
      opts?.googleVerifier ??
      new RealGoogleVerifier([WEB_CLIENT_ID, ANDROID_CLIENT_ID], async () => fakeGoogleClient),
    healthEncryptionKey: 'a'.repeat(64),
  });
}

async function seedOtp(phone: string, otp: string) {
  await OtpModel.create({
    phone,
    codeHash: hashOtp(otp, OTP_SECRET),
    attempts: 0,
    expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    createdAt: new Date(),
  });
}

type App = ReturnType<typeof buildTestApp>;

async function mobileLogin(app: App, phone: string) {
  await seedOtp(phone, '123456');
  const res = await request(app)
    .post('/api/v1/auth/otp/verify')
    .set('X-Client', 'mobile')
    .send({ phone, code: '123456' });
  return res;
}

beforeAll(startMongoMemory, 300_000);
afterEach(clearMongoCollections);
afterAll(stopMongoMemory);

describe('OTP verify: mobile vs web', () => {
  it('mobile: returns refreshToken in the body and sets no cookie', async () => {
    const app = buildTestApp();
    const res = await mobileLogin(app, '+917700000001');
    expect(res.status).toBe(200);
    expect(typeof res.body.accessToken).toBe('string');
    expect(typeof res.body.refreshToken).toBe('string');
    expect(res.body.user.phone).toBe('+917700000001');
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(await RefreshSessionModel.countDocuments()).toBe(1);
  });

  it('web: sets the httpOnly cookie and has no refreshToken in the body', async () => {
    const app = buildTestApp();
    await seedOtp('+917700000002', '123456');
    const res = await request(app)
      .post('/api/v1/auth/otp/verify')
      .send({ phone: '+917700000002', code: '123456' });
    expect(res.status).toBe(200);
    expect(res.body.refreshToken).toBeUndefined();
    expect(Object.keys(res.body).sort()).toEqual(['accessToken', 'user']);
    const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    expect(cookies[0]).toContain('eat2goal_refresh=');
    expect(cookies[0]).toContain('HttpOnly');
    expect(await RefreshSessionModel.countDocuments()).toBe(0);
  });

  it('treats the X-Client header case-insensitively and any other value as web', async () => {
    const app = buildTestApp();
    await seedOtp('+917700000003', '123456');
    const other = await request(app)
      .post('/api/v1/auth/otp/verify')
      .set('X-Client', 'desktop')
      .send({ phone: '+917700000003', code: '123456' });
    expect(other.body.refreshToken).toBeUndefined();

    await seedOtp('+917700000003', '123456');
    const upper = await request(app)
      .post('/api/v1/auth/otp/verify')
      .set('X-Client', 'MOBILE')
      .send({ phone: '+917700000003', code: '123456' });
    expect(typeof upper.body.refreshToken).toBe('string');
  });
});

describe('POST /auth/refresh (mobile)', () => {
  it('works with a body token, rotates it, and the new token works too', async () => {
    const app = buildTestApp();
    const login = await mobileLogin(app, '+917700000004');
    const first = login.body.refreshToken as string;

    const res = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Client', 'mobile')
      .send({ refreshToken: first });
    expect(res.status).toBe(200);
    expect(typeof res.body.accessToken).toBe('string');
    expect(typeof res.body.refreshToken).toBe('string');
    expect(res.body.refreshToken).not.toBe(first);
    expect(res.body.user.phone).toBe('+917700000004');
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(await RefreshSessionModel.countDocuments()).toBe(1);

    const second = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Client', 'mobile')
      .send({ refreshToken: res.body.refreshToken });
    expect(second.status).toBe(200);
  });

  it('rejects reuse of the old token, revokes the newer token too, and logs a warning with userId only', async () => {
    const lines: string[] = [];
    const logger = pino({ level: 'warn' }, { write: (line: string) => void lines.push(line) });
    const app = buildTestApp({ logger });
    const login = await mobileLogin(app, '+917700000005');
    const old = login.body.refreshToken as string;
    const userId = login.body.user.id as string;

    const rotated = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Client', 'mobile')
      .send({ refreshToken: old });
    expect(rotated.status).toBe(200);

    const reuse = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Client', 'mobile')
      .send({ refreshToken: old });
    expect(reuse.status).toBe(401);
    expect(reuse.body.error.code).toBe('UNAUTHORIZED');

    // The newer token was revoked as well (all mobile sessions of this user are gone).
    const afterReuse = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Client', 'mobile')
      .send({ refreshToken: rotated.body.refreshToken });
    expect(afterReuse.status).toBe(401);
    expect(await RefreshSessionModel.countDocuments()).toBe(0);

    const warning = lines.map((l) => JSON.parse(l) as Record<string, unknown>).find((l) => String(l.msg).includes('reuse'));
    expect(warning).toBeDefined();
    expect(warning?.userId).toBe(userId);
    const everything = lines.join('\n');
    expect(everything).not.toContain(old);
    expect(everything).not.toContain(rotated.body.refreshToken as string);
  });

  it('returns 400 for a missing or empty body token', async () => {
    const app = buildTestApp();
    const none = await request(app).post('/api/v1/auth/refresh').set('X-Client', 'mobile').send({});
    expect(none.status).toBe(400);
    expect(none.body.error.code).toBe('INVALID_BODY');
    const empty = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Client', 'mobile')
      .send({ refreshToken: '' });
    expect(empty.status).toBe(400);
  });

  it('returns 401 for garbage, and for a web-style token without a session id', async () => {
    const app = buildTestApp();
    const user = await UserModel.create({ phone: '+917700000006', role: 'user', tokenVersion: 0 });

    const garbage = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Client', 'mobile')
      .send({ refreshToken: 'not-a-token' });
    expect(garbage.status).toBe(401);

    const webStyle = signRefreshToken(user._id.toString(), 0, JWT_REFRESH_SECRET);
    const res = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Client', 'mobile')
      .send({ refreshToken: webStyle });
    expect(res.status).toBe(401);
  });

  it('returns 401 after the user logs out of web (tokenVersion bumped)', async () => {
    const app = buildTestApp();
    const login = await mobileLogin(app, '+917700000007');
    await UserModel.updateOne({ phone: '+917700000007' }, { $inc: { tokenVersion: 1 } });
    const res = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Client', 'mobile')
      .send({ refreshToken: login.body.refreshToken });
    expect(res.status).toBe(401);
  });

  it('a mobile token in the web cookie does not work on the web path', async () => {
    const app = buildTestApp();
    const login = await mobileLogin(app, '+917700000008');
    const res = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `eat2goal_refresh=${login.body.refreshToken as string}`);
    expect(res.status).toBe(401);
  });

  it('web refresh with the cookie still works and rotates the cookie', async () => {
    const app = buildTestApp();
    await seedOtp('+917700000009', '123456');
    const login = await request(app)
      .post('/api/v1/auth/otp/verify')
      .send({ phone: '+917700000009', code: '123456' });
    const cookie = ([] as string[]).concat(login.headers['set-cookie'] ?? [])[0] ?? '';

    const res = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);
    expect(res.status).toBe(200);
    expect(res.body.refreshToken).toBeUndefined();
    expect(([] as string[]).concat(res.headers['set-cookie'] ?? [])[0]).toContain('eat2goal_refresh=');
  });
});

describe('POST /auth/logout (mobile)', () => {
  it('revokes the session of the body token, so it cannot be refreshed any more', async () => {
    const app = buildTestApp();
    const login = await mobileLogin(app, '+917700000010');

    const out = await request(app)
      .post('/api/v1/auth/logout')
      .set('X-Client', 'mobile')
      .set('Authorization', `Bearer ${login.body.accessToken as string}`)
      .send({ refreshToken: login.body.refreshToken });
    expect(out.status).toBe(204);
    expect(await RefreshSessionModel.countDocuments()).toBe(0);

    const after = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Client', 'mobile')
      .send({ refreshToken: login.body.refreshToken });
    expect(after.status).toBe(401);

    // Mobile logout does not bump tokenVersion (web and other devices stay signed in).
    const user = await UserModel.findOne({ phone: '+917700000010' });
    expect(user?.tokenVersion).toBe(0);
  });

  it('only revokes that device: another mobile session keeps working', async () => {
    const app = buildTestApp();
    const a = await mobileLogin(app, '+917700000011');
    await seedOtp('+917700000011', '123456');
    const b = await request(app)
      .post('/api/v1/auth/otp/verify')
      .set('X-Client', 'mobile')
      .send({ phone: '+917700000011', code: '123456' });

    await request(app)
      .post('/api/v1/auth/logout')
      .set('X-Client', 'mobile')
      .set('Authorization', `Bearer ${a.body.accessToken as string}`)
      .send({ refreshToken: a.body.refreshToken });

    const res = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Client', 'mobile')
      .send({ refreshToken: b.body.refreshToken });
    expect(res.status).toBe(200);
  });

  it('returns 400 without a body token, 401 without an access token, and 401 for another user\'s token', async () => {
    const app = buildTestApp();
    const mine = await mobileLogin(app, '+917700000012');
    const other = await mobileLogin(app, '+917700000013');

    const noBody = await request(app)
      .post('/api/v1/auth/logout')
      .set('X-Client', 'mobile')
      .set('Authorization', `Bearer ${mine.body.accessToken as string}`)
      .send({});
    expect(noBody.status).toBe(400);

    const noAuth = await request(app)
      .post('/api/v1/auth/logout')
      .set('X-Client', 'mobile')
      .send({ refreshToken: mine.body.refreshToken });
    expect(noAuth.status).toBe(401);

    const foreign = await request(app)
      .post('/api/v1/auth/logout')
      .set('X-Client', 'mobile')
      .set('Authorization', `Bearer ${mine.body.accessToken as string}`)
      .send({ refreshToken: other.body.refreshToken });
    expect(foreign.status).toBe(401);
    expect(await RefreshSessionModel.countDocuments()).toBe(2);
  });
});

describe('POST /auth/google: audiences', () => {
  it('accepts a token for the Android audience (mobile gets refreshToken in the body)', async () => {
    const app = buildTestApp();
    const res = await request(app)
      .post('/api/v1/auth/google')
      .set('X-Client', 'mobile')
      .send({ idToken: `${ANDROID_CLIENT_ID}|google-sub-android` });
    expect(res.status).toBe(200);
    expect(res.body.user.googleId).toBe('google-sub-android');
    expect(typeof res.body.refreshToken).toBe('string');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('accepts a token for the web audience (web gets the cookie, no refreshToken in the body)', async () => {
    const app = buildTestApp();
    const res = await request(app)
      .post('/api/v1/auth/google')
      .send({ idToken: `${WEB_CLIENT_ID}|google-sub-web` });
    expect(res.status).toBe(200);
    expect(res.body.refreshToken).toBeUndefined();
    expect(([] as string[]).concat(res.headers['set-cookie'] ?? [])[0]).toContain('eat2goal_refresh=');
  });

  it('rejects a token for an unknown audience with 401 and creates no user', async () => {
    const app = buildTestApp();
    const res = await request(app)
      .post('/api/v1/auth/google')
      .set('X-Client', 'mobile')
      .send({ idToken: 'someone-elses-client.apps.googleusercontent.com|google-sub-evil' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_GOOGLE_TOKEN');
    expect(JSON.stringify(res.body)).not.toContain('someone-elses-client');
    expect(await UserModel.countDocuments()).toBe(0);
    expect(await RefreshSessionModel.countDocuments()).toBe(0);
  });
});
