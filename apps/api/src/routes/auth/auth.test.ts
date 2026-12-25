import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { createApp } from '../../app.js';
import { OtpModel } from '../../models/Otp.js';
import { UserModel } from '../../models/User.js';
import { clearMongoCollections, startMongoMemory, stopMongoMemory } from '../../test/mongoMemory.js';
import { ConsoleSmsProvider } from '../../services/sms/SmsProvider.js';
import { MockGoalParser } from '../../services/goal/GoalParser.js';
import { MockGoogleVerifier } from '../../services/google/GoogleVerifier.js';
import { hashOtp } from './otpUtils.js';
import { signAccessToken } from './jwtUtils.js';

const JWT_SECRET = 'test-jwt-secret-32-characters-long!!';
const JWT_REFRESH_SECRET = 'test-refresh-secret-32-chars-long!!';
const OTP_SECRET = 'test-otp-secret-16c';

function buildTestApp() {
  return createApp({
    webOrigin: 'http://localhost:5173',
    logger: pino({ level: 'silent' }),
    isProduction: false,
    jwtSecret: JWT_SECRET,
    jwtRefreshSecret: JWT_REFRESH_SECRET,
    otpSecret: OTP_SECRET,
    smsProvider: new ConsoleSmsProvider(),
    goalParser: new MockGoalParser(),
    googleVerifier: new MockGoogleVerifier(),
    healthEncryptionKey: 'a'.repeat(64),
  });
}

beforeAll(startMongoMemory, 300_000);
afterEach(clearMongoCollections);
afterAll(stopMongoMemory);

describe('POST /auth/otp/send', () => {
  it('returns 200 and creates an OTP doc for a valid phone', async () => {
    const app = buildTestApp();
    const res = await request(app)
      .post('/api/v1/auth/otp/send')
      .send({ phone: '+916600000001' });
    expect(res.status).toBe(200);
    expect(res.body.message).toBe('OTP sent');
    const otp = await OtpModel.findOne({ phone: '+916600000001' });
    expect(otp).not.toBeNull();
  });

  it('returns 400 for an invalid phone number', async () => {
    const app = buildTestApp();
    const res = await request(app)
      .post('/api/v1/auth/otp/send')
      .send({ phone: '12345' });
    expect(res.status).toBe(400);
  });

  it('returns 429 when resending within cooldown window', async () => {
    const app = buildTestApp();
    await request(app).post('/api/v1/auth/otp/send').send({ phone: '+916600000002' });
    const res = await request(app).post('/api/v1/auth/otp/send').send({ phone: '+916600000002' });
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
  });
});

describe('OTP resend: 60 seconds on the server', () => {
  const send = (app: ReturnType<typeof buildTestApp>, phone: string) =>
    request(app).post('/api/v1/auth/otp/send').send({ phone });

  it('says how long to wait', async () => {
    const app = buildTestApp();
    const phone = '+916600000101';
    expect((await send(app, phone)).body.resendInSeconds).toBe(60);
    const blocked = await send(app, phone);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_REQUESTS');
    expect(blocked.body.error.details.retryAfterSeconds).toBeGreaterThan(50);
    expect(blocked.body.error.details.retryAfterSeconds).toBeLessThanOrEqual(60);
  });

  it('stays blocked after too many wrong codes', async () => {
    const app = buildTestApp();
    const phone = '+916600000102';
    await send(app, phone);
    for (let i = 0; i < 6; i++) {
      await request(app).post('/api/v1/auth/otp/verify').send({ phone, code: '000000' });
    }
    expect(await OtpModel.findOne({ phone })).toBeNull();
    expect((await send(app, phone)).status).toBe(429);
  });

  it('several requests at once send one code', async () => {
    const app = buildTestApp();
    const phone = '+916600000103';
    const answers = await Promise.all([send(app, phone), send(app, phone), send(app, phone)]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 429, 429]);
    expect(await OtpModel.countDocuments({ phone })).toBe(1);
  });
});

describe('POST /auth/otp/verify', () => {
  async function seedOtp(phone: string, otp: string, overrides?: Partial<{ attempts: number; expiresAt: Date }>) {
    return OtpModel.create({
      phone,
      codeHash: hashOtp(otp, OTP_SECRET),
      attempts: overrides?.attempts ?? 0,
      expiresAt: overrides?.expiresAt ?? new Date(Date.now() + 5 * 60 * 1000),
      createdAt: new Date(),
    });
  }

  it('returns 200 and sets a refresh cookie on correct OTP', async () => {
    const app = buildTestApp();
    await seedOtp('+916600000003', '123456');
    const res = await request(app)
      .post('/api/v1/auth/otp/verify')
      .send({ phone: '+916600000003', code: '123456' });
    expect(res.status).toBe(200);
    expect(typeof res.body.accessToken).toBe('string');
    expect(res.body.user.phone).toBe('+916600000003');
    expect(res.headers['set-cookie']).toBeDefined();
  });

  it('creates a new user on first OTP verify', async () => {
    const app = buildTestApp();
    await seedOtp('+916600000004', '654321');
    await request(app)
      .post('/api/v1/auth/otp/verify')
      .send({ phone: '+916600000004', code: '654321' });
    const user = await UserModel.findOne({ phone: '+916600000004' });
    expect(user).not.toBeNull();
    expect(user?.role).toBe('user');
  });

  it('returns 400 for wrong OTP code', async () => {
    const app = buildTestApp();
    await seedOtp('+916600000005', '111111');
    const res = await request(app)
      .post('/api/v1/auth/otp/verify')
      .send({ phone: '+916600000005', code: '999999' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('OTP_WRONG');
  });

  it('returns 400 after max wrong attempts and deletes the OTP', async () => {
    const app = buildTestApp();
    await seedOtp('+916600000006', '222222', { attempts: 5 });
    const res = await request(app)
      .post('/api/v1/auth/otp/verify')
      .send({ phone: '+916600000006', code: '999999' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('OTP_MAX_ATTEMPTS');
    const doc = await OtpModel.findOne({ phone: '+916600000006' });
    expect(doc).toBeNull();
  });

  it('returns 400 for expired OTP', async () => {
    const app = buildTestApp();
    await seedOtp('+916600000007', '333333', { expiresAt: new Date(Date.now() - 1000) });
    const res = await request(app)
      .post('/api/v1/auth/otp/verify')
      .send({ phone: '+916600000007', code: '333333' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('OTP_EXPIRED');
  });
});

describe('POST /auth/google', () => {
  it('creates user and returns tokens for a new Google identity', async () => {
    const app = buildTestApp();
    const res = await request(app)
      .post('/api/v1/auth/google')
      .send({ idToken: 'mock-google-sub-001' });
    expect(res.status).toBe(200);
    expect(typeof res.body.accessToken).toBe('string');
    expect(res.body.user.googleId).toBe('mock-google-sub-001');
  });

  it('returns same user on repeat Google login', async () => {
    const app = buildTestApp();
    const r1 = await request(app)
      .post('/api/v1/auth/google')
      .send({ idToken: 'mock-google-sub-002' });
    const r2 = await request(app)
      .post('/api/v1/auth/google')
      .send({ idToken: 'mock-google-sub-002' });
    expect(r1.body.user.id).toBe(r2.body.user.id);
  });
});

describe('POST /auth/refresh', () => {
  it('returns a new access token using the refresh cookie', async () => {
    const app = buildTestApp();
    // Log in first
    await OtpModel.create({
      phone: '+916600000008',
      codeHash: hashOtp('444444', OTP_SECRET),
      attempts: 0,
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      createdAt: new Date(),
    });
    const loginRes = await request(app)
      .post('/api/v1/auth/otp/verify')
      .send({ phone: '+916600000008', code: '444444' });

    const cookie = loginRes.headers['set-cookie'] as string[] | string;
    const cookieStr = Array.isArray(cookie) ? cookie[0] : cookie;

    const res = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookieStr ?? '');
    expect(res.status).toBe(200);
    expect(typeof res.body.accessToken).toBe('string');
  });

  it('returns 401 without a cookie', async () => {
    const app = buildTestApp();
    const res = await request(app).post('/api/v1/auth/refresh');
    expect(res.status).toBe(401);
  });
});

describe('POST /auth/logout', () => {
  it('bumps tokenVersion so old refresh tokens stop working', async () => {
    const app = buildTestApp();
    const user = await UserModel.create({ phone: '+916600000009', role: 'user', tokenVersion: 0 });
    const token = signAccessToken(user._id.toString(), 'user', JWT_SECRET);

    await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${token}`);

    const updated = await UserModel.findById(user._id);
    expect(updated?.tokenVersion).toBe(1);
  });

  it('returns 401 without an access token', async () => {
    const app = buildTestApp();
    const res = await request(app).post('/api/v1/auth/logout');
    expect(res.status).toBe(401);
  });
});

describe('requireAuth middleware', () => {
  it('returns 401 on a protected route without a token', async () => {
    const app = buildTestApp();
    const res = await request(app).get('/api/v1/profile');
    expect(res.status).toBe(401);
  });

  it('returns 403 when a user tries to access admin routes', async () => {
    const app = buildTestApp();
    const user = await UserModel.create({ phone: '+916600000010', role: 'user', tokenVersion: 0 });
    const token = signAccessToken(user._id.toString(), 'user', JWT_SECRET);

    const res = await request(app)
      .get('/api/v1/admin/foods')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});
