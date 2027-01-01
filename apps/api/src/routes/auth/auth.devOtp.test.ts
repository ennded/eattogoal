import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { createApp } from '../../app.js';
import { OtpModel } from '../../models/Otp.js';
import { clearMongoCollections, startMongoMemory, stopMongoMemory } from '../../test/mongoMemory.js';
import { ConsoleSmsProvider, type SmsProvider } from '../../services/sms/SmsProvider.js';
import { MockGoalParser } from '../../services/goal/GoalParser.js';
import { MockGoogleVerifier } from '../../services/google/GoogleVerifier.js';

const OTP_SECRET = 'test-otp-secret-16c';

/** Stands in for a real SMS service: it sends, and has no `exposesOtpInDev` flag. */
class FakeRealSmsProvider implements SmsProvider {
  readonly sent: { phone: string; message: string }[] = [];
  async send(phone: string, message: string): Promise<void> {
    this.sent.push({ phone, message });
  }
}

type NodeEnv = 'development' | 'test' | 'production' | undefined;

function buildApp(opts: { nodeEnv: NodeEnv; sms: SmsProvider; isProduction?: boolean; devOtpInResponse?: boolean }) {
  return createApp({
    webOrigin: 'http://localhost:5173',
    logger: pino({ level: 'silent' }),
    isProduction: opts.isProduction ?? opts.nodeEnv === 'production',
    jwtSecret: 'test-jwt-secret-32-characters-long!!',
    jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!',
    otpSecret: OTP_SECRET,
    smsProvider: opts.sms,
    goalParser: new MockGoalParser(),
    googleVerifier: new MockGoogleVerifier(),
    healthEncryptionKey: 'a'.repeat(64),
    nodeEnv: opts.nodeEnv,
    // On in every test but one, so that the other conditions are what stops the code.
    devOtpInResponse: 'devOtpInResponse' in opts ? opts.devOtpInResponse : true,
  });
}

// ConsoleSmsProvider prints the code to the console; keep the test output quiet.
function quietConsoleProvider(): ConsoleSmsProvider {
  const provider = new ConsoleSmsProvider();
  provider.send = async () => undefined;
  return provider;
}

beforeAll(startMongoMemory, 300_000);
afterEach(clearMongoCollections);
afterAll(stopMongoMemory);

describe('POST /auth/otp/send: devOtp', () => {
  it('development + console provider: returns devOtp, and that code verifies', async () => {
    const app = buildApp({ nodeEnv: 'development', sms: quietConsoleProvider() });
    const send = await request(app).post('/api/v1/auth/otp/send').send({ phone: '+919900000001' });
    expect(send.status).toBe(200);
    expect(send.body.message).toBe('OTP sent');
    expect(send.body.devOtp).toMatch(/^\d{6}$/);
    expect(Object.keys(send.body).sort()).toEqual(['devOtp', 'message', 'resendInSeconds']);

    const verify = await request(app)
      .post('/api/v1/auth/otp/verify')
      .send({ phone: '+919900000001', code: send.body.devOtp });
    expect(verify.status).toBe(200);
  });

  it.each([false, undefined])('development, but DEV_OTP_IN_RESPONSE is %s: never returns devOtp', async (devOtpInResponse) => {
    const app = buildApp({ nodeEnv: 'development', sms: quietConsoleProvider(), devOtpInResponse });
    const send = await request(app).post('/api/v1/auth/otp/send').send({ phone: '+919900000004' });
    expect(send.status).toBe(200);
    expect(send.body).toEqual({ message: 'OTP sent', resendInSeconds: 60 });
  });

  it('development + a real-style provider (no flag): never returns devOtp, and still sends the SMS', async () => {
    const sms = new FakeRealSmsProvider();
    const app = buildApp({ nodeEnv: 'development', sms });
    const send = await request(app).post('/api/v1/auth/otp/send').send({ phone: '+919900000002' });
    expect(send.status).toBe(200);
    expect(send.body).toEqual({ message: 'OTP sent', resendInSeconds: 60 });
    expect(sms.sent).toHaveLength(1);
    expect(sms.sent[0]?.message).toMatch(/\d{6}/);
  });

  it('production + console provider: never returns devOtp', async () => {
    const app = buildApp({ nodeEnv: 'production', sms: quietConsoleProvider() });
    const send = await request(app).post('/api/v1/auth/otp/send').send({ phone: '+919900000003' });
    expect(send.status).toBe(200);
    expect(send.body).toEqual({ message: 'OTP sent', resendInSeconds: 60 });
    expect(JSON.stringify(send.body)).not.toContain('devOtp');
    // The OTP was still created, so login works through the real channel.
    expect(await OtpModel.countDocuments({ phone: '+919900000003' })).toBe(1);
  });

  it('test environment + console provider: no devOtp', async () => {
    const app = buildApp({ nodeEnv: 'test', sms: quietConsoleProvider() });
    const send = await request(app).post('/api/v1/auth/otp/send').send({ phone: '+919900000005' });
    expect(send.body).toEqual({ message: 'OTP sent', resendInSeconds: 60 });
  });

  it('nodeEnv not given (default): no devOtp', async () => {
    const app = buildApp({ nodeEnv: undefined, sms: quietConsoleProvider() });
    const send = await request(app).post('/api/v1/auth/otp/send').send({ phone: '+919900000006' });
    expect(send.body).toEqual({ message: 'OTP sent', resendInSeconds: 60 });
  });

  it('a rejected send (cooldown) never leaks a code', async () => {
    const app = buildApp({ nodeEnv: 'development', sms: quietConsoleProvider() });
    await request(app).post('/api/v1/auth/otp/send').send({ phone: '+919900000007' });
    const second = await request(app).post('/api/v1/auth/otp/send').send({ phone: '+919900000007' });
    expect(second.status).toBe(429);
    expect(second.body.devOtp).toBeUndefined();
    expect(JSON.stringify(second.body)).not.toMatch(/\d{6}/);
  });
});
