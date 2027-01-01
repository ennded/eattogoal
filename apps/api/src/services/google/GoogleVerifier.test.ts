import { describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../../config/env.js';
import { RealGoogleVerifier, type GoogleIdTokenClient } from './GoogleVerifier.js';

function clientReturning(payload: { sub?: string } | undefined): GoogleIdTokenClient & {
  verifyIdToken: ReturnType<typeof vi.fn>;
} {
  return { verifyIdToken: vi.fn(async () => ({ getPayload: () => payload })) };
}

describe('RealGoogleVerifier', () => {
  it('passes every configured client ID as the allowed audience', async () => {
    const client = clientReturning({ sub: 'abc' });
    const verifier = new RealGoogleVerifier(['web-id', 'android-id'], async () => client);
    await expect(verifier.verify('token')).resolves.toMatchObject({ sub: 'abc' });
    expect(client.verifyIdToken).toHaveBeenCalledWith({ idToken: 'token', audience: ['web-id', 'android-id'] });
  });

  it('still accepts a single client ID string', async () => {
    const client = clientReturning({ sub: 'abc' });
    await new RealGoogleVerifier('web-id', async () => client).verify('token');
    expect(client.verifyIdToken).toHaveBeenCalledWith({ idToken: 'token', audience: ['web-id'] });
  });

  it('refuses to start without a client ID', () => {
    expect(() => new RealGoogleVerifier([])).toThrow(/at least one/);
    expect(() => new RealGoogleVerifier(['', ''])).toThrow(/at least one/);
  });

  it('throws when Google returns no subject', async () => {
    const verifier = new RealGoogleVerifier(['web-id'], async () => clientReturning(undefined));
    await expect(verifier.verify('token')).rejects.toThrow(/missing sub/);
  });
});

describe('env: GOOGLE_ANDROID_CLIENT_ID', () => {
  const base = {
    NODE_ENV: 'test',
    MONGODB_URI: 'mongodb://127.0.0.1:27017/test',
    WEB_ORIGIN: 'http://localhost:5173',
    JWT_SECRET: 'x'.repeat(32),
    JWT_REFRESH_SECRET: 'y'.repeat(32),
    OTP_SECRET: 'z'.repeat(16),
    HEALTH_ENCRYPTION_KEY: 'a'.repeat(64),
  };

  it('is optional', () => {
    expect(loadEnv(base).GOOGLE_ANDROID_CLIENT_ID).toBeUndefined();
  });

  it('is read when set', () => {
    expect(loadEnv({ ...base, GOOGLE_ANDROID_CLIENT_ID: 'android-id' }).GOOGLE_ANDROID_CLIENT_ID).toBe('android-id');
  });
});
