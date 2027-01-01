import { describe, expect, it } from 'vitest';
import { RealGoogleVerifier } from '../services/google/GoogleVerifier.js';
import { MockGoalParser } from '../services/goal/GoalParser.js';
import { ConsoleSmsProvider } from '../services/sms/SmsProvider.js';
import { loadEnv } from './env.js';
import { createProviders } from './providers.js';

const providers = (extra: NodeJS.ProcessEnv) =>
  createProviders(loadEnv({
    WEB_ORIGIN: 'http://localhost:5173', MONGODB_URI: 'mongodb://mock-host/eat2goal', HEALTH_ENCRYPTION_KEY: 'a'.repeat(64),
    JWT_SECRET: 'x'.repeat(32), JWT_REFRESH_SECRET: 'y'.repeat(32), OTP_SECRET: 'z'.repeat(32), ...extra,
  }));

describe('createProviders', () => {
  it('production with Google login only: no SMS provider and no goal parser', () => {
    const { smsProvider, goalParser, googleVerifier } = providers({ NODE_ENV: 'production', GOOGLE_CLIENT_ID: 'mock-web-id' });
    expect(smsProvider).toBeUndefined();
    expect(goalParser).toBeUndefined();
    expect(googleVerifier).toBeInstanceOf(RealGoogleVerifier);
  });

  it('production with phone login on refuses to start without a real SMS provider, also with Google', () => {
    expect(() => providers({ NODE_ENV: 'production', PHONE_LOGIN_ENABLED: 'true' })).toThrow(/real SMS provider/);
    expect(() => providers({ NODE_ENV: 'production', PHONE_LOGIN_ENABLED: 'true', GOOGLE_CLIENT_ID: 'mock-web-id' })).toThrow(/real SMS provider/);
  });

  it('development: phone login only when it is turned on, and the keyword goal parser', () => {
    expect(providers({ NODE_ENV: 'development' })).toMatchObject({ smsProvider: undefined, googleVerifier: undefined, goalParser: expect.any(MockGoalParser) });
    expect(providers({ NODE_ENV: 'development', PHONE_LOGIN_ENABLED: 'true' }).smsProvider).toBeInstanceOf(ConsoleSmsProvider);
  });
});
