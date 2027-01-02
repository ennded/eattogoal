import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

const GOOD = {
  NODE_ENV: 'production', WEB_ORIGIN: 'https://app.example', MONGODB_URI: 'mongodb://mock-host/eat2goal',
  JWT_SECRET: 'x'.repeat(32), JWT_REFRESH_SECRET: 'y'.repeat(32), OTP_SECRET: 'z'.repeat(32), HEALTH_ENCRYPTION_KEY: 'a'.repeat(64),
  GOOGLE_CLIENT_ID: 'mock-web-id',
};
const DEV = { ...GOOD, NODE_ENV: 'development', WEB_ORIGIN: 'http://localhost:5173' };

/** The message of the refusal. Fails when the values are accepted. */
function refusal(source: NodeJS.ProcessEnv): string {
  try {
    loadEnv(source);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('These values were accepted');
}

/** Every secret, key, client ID and database address in .env.example, also the ones behind a #. */
const placeholders = [...fs.readFileSync(new URL('../../../../.env.example', import.meta.url), 'utf-8').matchAll(/^(?:# )?([A-Z_]+)=(.+?)\r?$/gm)]
  .map((m) => [m[1]!, m[2]!] as const)
  .filter(([name]) => /SECRET|KEY|CLIENT_ID|MONGODB_URI/.test(name));

describe('loadEnv', () => {
  it('accepts good values, with safe defaults', () => {
    expect(loadEnv(GOOD)).toMatchObject({ NODE_ENV: 'production', TRUST_PROXY_HOPS: 0, DEV_OTP_IN_RESPONSE: false, PHONE_LOGIN_ENABLED: false });
    expect(loadEnv({ ...GOOD, TRUST_PROXY_HOPS: '1' }).TRUST_PROXY_HOPS).toBe(1);
    expect(loadEnv(DEV).DEV_OTP_IN_RESPONSE).toBe(false);
    expect(loadEnv({ ...DEV, DEV_OTP_IN_RESPONSE: 'true' }).DEV_OTP_IN_RESPONSE).toBe(true);
  });

  it.each([undefined, '', 'prod'])('refuses NODE_ENV %s', (NODE_ENV) => {
    expect(refusal({ ...DEV, NODE_ENV })).toContain('NODE_ENV: NODE_ENV must be set');
  });

  it('finds the placeholders of .env.example', () => {
    expect(placeholders.map(([name]) => name).sort()).toEqual([
      'GOOGLE_ANDROID_CLIENT_ID', 'GOOGLE_CLIENT_ID', 'HEALTH_ENCRYPTION_KEY', 'INSTAMART_TOKEN_KEY', 'JWT_REFRESH_SECRET', 'JWT_SECRET', 'MONGODB_URI', 'OTP_SECRET',
    ]);
  });

  it.each(placeholders)('production refuses the placeholder of %s, and does not repeat it', (name, value) => {
    const message = refusal({ ...GOOD, [name]: value });
    expect(message).toContain(`- ${name}: `);
    expect(message).not.toContain(value);
  });

  it.each([
    ['JWT_SECRET', 'JWT_REFRESH_SECRET'], ['JWT_SECRET', 'OTP_SECRET'], ['JWT_REFRESH_SECRET', 'OTP_SECRET'],
  ])('production refuses the same value for %s and %s, and does not repeat it', (first, second) => {
    const value = 'mock-value-used-two-times-0123456789';
    const message = refusal({ ...GOOD, [first]: value, [second]: value });
    expect(message).toContain(`${second}: Must not be the same as ${first}`);
    expect(message).not.toContain(value);
  });

  it.each(['https://app.example', 'http://8.8.8.8:5173', 'http://172.32.0.1', 'http://10.example.com', 'http://localhost.example.com', 'http://[2001:db8::1]'])(
    'development refuses the public WEB_ORIGIN %s', (WEB_ORIGIN) => {
      const message = refusal({ ...DEV, WEB_ORIGIN });
      expect(message).toContain('WEB_ORIGIN: In development');
      expect(message).not.toContain(WEB_ORIGIN);
    });

  it.each(['http://127.0.0.1:5173', 'http://192.168.1.20:5173', 'http://10.0.2.2:5173', 'http://172.16.0.5', 'http://[::1]:5173', 'http://[fd00::1]'])(
    'development accepts the local WEB_ORIGIN %s', (WEB_ORIGIN) => {
      expect(loadEnv({ ...DEV, WEB_ORIGIN }).WEB_ORIGIN).toBe(WEB_ORIGIN);
    });

  it.each(['true', '-1', '1.5', 'one'])('refuses TRUST_PROXY_HOPS %s', (TRUST_PROXY_HOPS) => {
    expect(refusal({ ...GOOD, TRUST_PROXY_HOPS })).toContain('- TRUST_PROXY_HOPS: ');
  });

  it.each([undefined, '', ' '])('production with phone login off refuses GOOGLE_CLIENT_ID "%s"', (GOOGLE_CLIENT_ID) => {
    expect(refusal({ ...GOOD, GOOGLE_CLIENT_ID })).toContain('- GOOGLE_CLIENT_ID: Required');
    // The Android ID alone is not enough: both apps ask Google with the web client ID.
    expect(refusal({ ...GOOD, GOOGLE_CLIENT_ID, GOOGLE_ANDROID_CLIENT_ID: 'mock-android-id' })).toContain('- GOOGLE_CLIENT_ID: Required');
    expect(loadEnv({ ...DEV, GOOGLE_CLIENT_ID }).PHONE_LOGIN_ENABLED).toBe(false);
  });

  it('production refuses DEV_OTP_IN_RESPONSE=true', () => {
    expect(refusal({ ...GOOD, DEV_OTP_IN_RESPONSE: 'true' })).toContain('DEV_OTP_IN_RESPONSE: Cannot be true in production');
  });
});
