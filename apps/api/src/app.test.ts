import { describe, expect, it } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { healthResponseSchema } from '@eat2goal/shared';
import { createApp } from './app.js';
import { ConsoleSmsProvider } from './services/sms/SmsProvider.js';
import { MockGoalParser } from './services/goal/GoalParser.js';
import { MockGoogleVerifier } from './services/google/GoogleVerifier.js';

function buildTestApp() {
  return createApp({
    webOrigin: 'http://localhost:5173',
    logger: pino({ level: 'silent' }),
    isProduction: false,
    jwtSecret: 'test-jwt-secret-32-characters-long!!',
    jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!',
    otpSecret: 'test-otp-secret-16c',
    smsProvider: new ConsoleSmsProvider(),
    goalParser: new MockGoalParser(),
    googleVerifier: new MockGoogleVerifier(),
    healthEncryptionKey: 'a'.repeat(64),
  });
}

describe('GET /api/v1/health', () => {
  it('returns 200 with a payload matching the shared schema (db mocked as disconnected)', async () => {
    const app = buildTestApp();

    const response = await request(app).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(() => healthResponseSchema.parse(response.body)).not.toThrow();
    expect(response.body.status).toBe('ok');
    expect(response.body.db).toBe('disconnected');
  });
});

describe('unknown routes', () => {
  it('returns 404 with the standard error shape', async () => {
    const app = buildTestApp();

    const response = await request(app).get('/api/v1/does-not-exist');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: expect.any(String),
      },
    });
  });
});
