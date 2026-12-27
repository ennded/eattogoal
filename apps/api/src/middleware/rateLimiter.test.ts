import { describe, expect, it } from 'vitest';
import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { Types } from 'mongoose';
import { RATE_LIMIT_MAX_REQUESTS, RATE_LIMIT_MAX_REQUESTS_PER_USER } from '../config/constants.js';
import { REFRESH_COOKIE_NAME, signAccessToken, signRefreshToken } from '../routes/auth/jwtUtils.js';
import { createApiLimiter } from './rateLimiter.js';

// All requests of these tests come from one IP address, like mobile users who share one.

const jwtSecret = 'test-jwt-secret-32-characters-long!!';
const jwtRefreshSecret = 'test-refresh-secret-32-chars-long!!';
const PLAN = '/api/v1/plans/current';
const OTP = '/api/v1/auth/otp/send';
const REFRESH = '/api/v1/auth/refresh';

function setup() {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api', createApiLimiter({ jwtSecret, jwtRefreshSecret }));
  app.use((_req, res) => void res.json({ ok: true }));
  const server = app.listen(0);
  const send = (path: string, { token, body, cookie }: { token?: string; body?: object; cookie?: string } = {}) => {
    const r = request(server).post(path);
    if (token) r.set('Authorization', `Bearer ${token}`);
    if (cookie) r.set('Cookie', cookie);
    return r.send(body ?? {});
  };
  /** Sends n requests and says how many were let through. */
  const count = async (n: number, path: string, options?: Parameters<typeof send>[1]) => {
    let passed = 0;
    for (let i = 0; i < n; i++) if ((await send(path, options)).status === 200) passed++;
    return passed;
  };
  return { send, count, close: () => server.close() };
}
const userToken = (secret = jwtSecret) => signAccessToken(new Types.ObjectId().toString(), 'user', secret);

describe('rate limit', () => {
  it('two users on one IP do not use up each other, and the limits are 300 and 100', async () => {
    expect([RATE_LIMIT_MAX_REQUESTS_PER_USER, RATE_LIMIT_MAX_REQUESTS]).toEqual([300, 100]);
    const { send, count, close } = setup();
    const [asha, ravi] = [userToken(), userToken()];
    expect(await count(301, PLAN, { token: asha })).toBe(300);
    expect((await send(PLAN, { token: ravi })).status).toBe(200);
    // A busy user does not stop others on the same IP from logging in either.
    expect((await send(OTP)).status).toBe(200);
    close();
  });

  it('says how long to wait, in the usual error shape', async () => {
    const { send, count, close } = setup();
    await count(100, PLAN);
    const refused = await send(PLAN);
    expect(refused.status).toBe(429);
    expect(refused.body).toEqual({ error: { code: 'RATE_LIMITED', message: 'Please wait a moment, then try again.', details: { retryAfterSeconds: expect.any(Number) } } });
    expect(refused.body.error.details.retryAfterSeconds).toBeGreaterThan(0);
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
    close();
  });

  it('login and OTP stay at 100 for each IP, also with a valid login or other spelling', async () => {
    const { send, count, close } = setup();
    expect(await count(60, OTP, { token: userToken() })).toBe(60);
    expect(await count(41, '/api/v1/AUTH/otp/verify', { token: userToken() })).toBe(40);
    expect((await send('/api/v1/auth/google', { token: userToken() })).status).toBe(429);
    close();
  });

  it('a made-up token is counted by IP', async () => {
    const { send, count, close } = setup();
    expect(await count(101, PLAN, { token: 'made-up' })).toBe(100);
    expect((await send(PLAN, { token: userToken('another-secret-32-characters-long!!!') })).status).toBe(429);
    close();
  });

  it('refreshing a login counts for its user, in the app and on the web. A made-up refresh token counts for the IP', async () => {
    const { send, count, close } = setup();
    expect(await count(101, REFRESH, { body: { refreshToken: 'made-up' } })).toBe(100);
    const token = signRefreshToken(new Types.ObjectId().toString(), 0, jwtRefreshSecret);
    expect((await send(REFRESH, { body: { refreshToken: token } })).status).toBe(200);
    expect((await send(REFRESH, { cookie: `${REFRESH_COOKIE_NAME}=${token}` })).status).toBe(200);
    // Not a way around the login limit
    expect((await send(OTP, { body: { refreshToken: token } })).status).toBe(429);
    close();
  });
});
