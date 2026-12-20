import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { createApp } from '../app.js';
import { OtpModel } from '../models/Otp.js';
import { clearMongoCollections, startMongoMemory, stopMongoMemory } from '../test/mongoMemory.js';
import { ConsoleSmsProvider } from '../services/sms/SmsProvider.js';
import { MockGoalParser } from '../services/goal/GoalParser.js';
import { MockGoogleVerifier } from '../services/google/GoogleVerifier.js';
import { hashOtp } from '../routes/auth/otpUtils.js';

const OTP_SECRET = 'test-otp-secret-16c';

// The test logger has NO redact settings of its own: redaction must come from createApp().
function buildTestApp(lines: string[]) {
  const logger = pino({ level: 'info' }, { write: (line: string) => void lines.push(line) });
  return createApp({
    webOrigin: 'http://localhost:5173',
    logger,
    isProduction: false,
    jwtSecret: 'test-jwt-secret-32-characters-long!!',
    jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!',
    otpSecret: OTP_SECRET,
    smsProvider: new ConsoleSmsProvider(),
    goalParser: new MockGoalParser(),
    googleVerifier: new MockGoogleVerifier(),
    healthEncryptionKey: 'a'.repeat(64),
  });
}

async function seedOtp(phone: string) {
  await OtpModel.create({
    phone,
    codeHash: hashOtp('123456', OTP_SECRET),
    attempts: 0,
    expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    createdAt: new Date(),
  });
}

beforeAll(startMongoMemory, 300_000);
afterEach(clearMongoCollections);
afterAll(stopMongoMemory);

describe('request logging never contains tokens', () => {
  it('redacts Authorization, Cookie and Set-Cookie, and keeps the rest of the request log', async () => {
    const lines: string[] = [];
    const app = buildTestApp(lines);

    // Web login: the RESPONSE sets the refresh cookie.
    await seedOtp('+918800000001');
    const login = await request(app)
      .post('/api/v1/auth/otp/verify')
      .send({ phone: '+918800000001', code: '123456' });
    const accessToken = login.body.accessToken as string;
    const cookie = ([] as string[]).concat(login.headers['set-cookie'] ?? [])[0]!.split(';')[0]!;
    const refreshFromCookie = cookie.split('=')[1]!;

    // Web refresh: the REQUEST carries the cookie (and the response sets a new one).
    const refreshed = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);
    const newCookie = ([] as string[]).concat(refreshed.headers['set-cookie'] ?? [])[0]!.split(';')[0]!;

    // Logout: the REQUEST carries the access token in Authorization.
    await request(app).post('/api/v1/auth/logout').set('Authorization', `Bearer ${accessToken}`);

    // Mobile login: the refresh token is in the response BODY, which is never logged.
    await seedOtp('+918800000002');
    const mobile = await request(app)
      .post('/api/v1/auth/otp/verify')
      .set('X-Client', 'mobile')
      .send({ phone: '+918800000002', code: '123456' });

    const everything = lines.join('\n');

    // No token, in any form, anywhere in the log.
    expect(everything).not.toContain('eyJ');
    expect(everything).not.toContain(accessToken);
    expect(everything).not.toContain(refreshFromCookie);
    expect(everything).not.toContain(newCookie.split('=')[1]!);
    expect(everything).not.toContain(mobile.body.refreshToken as string);
    expect(everything).not.toContain(mobile.body.accessToken as string);

    // The request logs still exist and are useful: method, url, status.
    const entries = lines.map((l) => JSON.parse(l) as Record<string, any>); // eslint-disable-line @typescript-eslint/no-explicit-any
    const requestLogs = entries.filter((e) => e.msg === 'request completed');
    expect(requestLogs.length).toBeGreaterThanOrEqual(4);
    const logoutLog = requestLogs.find((e) => e.req.url === '/api/v1/auth/logout');
    expect(logoutLog?.req.method).toBe('POST');
    expect(logoutLog?.res.statusCode).toBe(204);

    // The sensitive fields are present but censored.
    expect(logoutLog?.req.headers.authorization).toBe('[Redacted]');
    const refreshLog = requestLogs.find((e) => e.req.url === '/api/v1/auth/refresh');
    expect(refreshLog?.req.headers.cookie).toBe('[Redacted]');
    expect(refreshLog?.res.headers['set-cookie']).toBe('[Redacted]');
    const verifyLog = requestLogs.find((e) => e.req.url === '/api/v1/auth/otp/verify');
    expect(verifyLog?.res.headers['set-cookie']).toBe('[Redacted]');
  });
});
