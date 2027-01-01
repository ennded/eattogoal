import pino from 'pino';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { MockGoalParser } from '../services/goal/GoalParser.js';
import { ConsoleSmsProvider } from '../services/sms/SmsProvider.js';
import { OtpService } from '../services/otp/otpService.js';
import { safeError } from './safeError.js';

// Made-up private data. No database: nothing here gets that far.
const PRIVATE = ['mock-token-abc', '83.7', 'peanut', '+919812345678', 'mock-note'];
const SEND = '/api/v1/auth/otp/send';

function setup() {
  const lines: string[] = [];
  const app = createApp({
    webOrigin: 'http://localhost:5173', logger: pino({ level: 'trace' }, { write: (line: string) => void lines.push(line) }), isProduction: false,
    jwtSecret: 'test-jwt-secret-32-characters-long!!', jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!', otpSecret: 'test-otp-secret-16c',
    smsProvider: new ConsoleSmsProvider(), goalParser: new MockGoalParser(), healthEncryptionKey: 'a'.repeat(64),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const entry = (msg: string) => lines.map((l) => JSON.parse(l) as Record<string, any>).find((l) => l.msg === msg);
  return { app, lines, entry };
}
function expectNothingPrivate(...texts: string[]) {
  for (const text of texts) for (const secret of PRIVATE) expect(text).not.toContain(secret);
}
/** The route fails with this error, as it would when the database refuses something. */
const failWith = (err: unknown) => vi.spyOn(OtpService.prototype, 'send').mockRejectedValueOnce(err);

afterEach(() => void vi.restoreAllMocks());

describe('error handler', () => {
  it('broken JSON: 400 with a fixed text, and nothing of the body in the log or the answer', async () => {
    const { app, lines, entry } = setup();
    for (const body of ['{"token":"mock-token-abc","weightKg":83.7,"allergens":["peanut"]', 'mock-token-abc', '{"weightKg":83.7 peanut}']) {
      const res = await request(app).post(SEND).set('Content-Type', 'application/json').send(body);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: { code: 'INVALID_JSON', message: 'The request is not valid JSON.' } });
    }
    expect(entry('Request error')).toMatchObject({ status: 400, code: 'INVALID_JSON', err: { name: 'SyntaxError', stack: expect.stringMatching(/^\s+at /) } });
    expectNothingPrivate(lines.join(''));
  });

  it('a too large body: 413 with a fixed text', async () => {
    const { app, lines } = setup();
    const res = await request(app).post(SEND).send({ note: 'mock-note'.repeat(20_000) });
    expect(res.status).toBe(413);
    expect(res.body).toEqual({ error: { code: 'BODY_TOO_LARGE', message: 'The request is too large.' } });
    expectNothingPrivate(lines.join(''));
  });

  it('a duplicate key: the phone is not in the log or the answer, but the code and the place are', async () => {
    const { app, lines, entry } = setup();
    const err = Object.assign(new Error('E11000 duplicate key error collection: users dup key: { phone: "+919812345678" }'), {
      name: 'MongoServerError', code: 11000, keyValue: { phone: '+919812345678' }, errorResponse: { errmsg: '+919812345678' },
    });
    failWith(err);
    const res = await request(app).post(SEND).send({ phone: '+919812345678' });
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' } });
    const logged = entry('Request error')!;
    expect(logged).toMatchObject({ status: 500, code: 'INTERNAL_ERROR' });
    expect(Object.keys(logged.err).sort()).toEqual(['code', 'name', 'stack']);
    expect(logged.err).toMatchObject({ name: 'MongoServerError', code: 11000, stack: expect.stringContaining('errorHandler.test') });
    expectNothingPrivate(lines.join(''), res.text);
  });

  it('a message with several lines, a cause and nested errors: none of it is logged', async () => {
    const { app, lines, entry } = setup();
    const cause = new Error('weight 83.7');
    const err = new AggregateError([new Error('allergy peanut')], 'first line\n    at +919812345678 (mock-note:1:2)\n  mock-token-abc', { cause });
    failWith(err);
    const res = await request(app).post(SEND).send({ phone: '+919812345678' });
    expect(entry('Request error')!.err.name).toBe('AggregateError');
    for (const line of (entry('Request error')!.err.stack as string).split('\n')) expect(line).toMatch(/^\s+at \S/);
    expectNothingPrivate(lines.join(''), res.text);
  });
});

describe('request logger (pino-http)', () => {
  it('logs no query text, login, cookie or address of the page before', async () => {
    const { app, lines, entry } = setup();
    await request(app).get('/api/v1/plans/current?search=peanut&anything=mock-note&mock-token-abc')
      .set('Authorization', 'Bearer mock-token-abc').set('Cookie', 'refreshToken=mock-token-abc').set('Referer', 'http://localhost:5173/foods?search=peanut');
    const { req } = entry('request completed')!;
    expect(req).toMatchObject({ method: 'GET', url: '/api/v1/plans/current?[Redacted]', headers: { authorization: '[Redacted]', cookie: '[Redacted]', referer: 'http://localhost:5173/foods?[Redacted]' } });
    expect(req).not.toHaveProperty('query');
    expectNothingPrivate(lines.join(''));
  });

  it('an error it logs itself has only the safe fields', async () => {
    const { app, lines, entry } = setup();
    vi.spyOn(OtpService.prototype, 'send').mockImplementationOnce(() => new Promise(() => undefined));
    // The answer breaks off: pino-http then logs the error of the response.
    const server = app.listen(0);
    server.prependListener('request', (_req, res) => {
      setTimeout(() => {
        res.emit('error', Object.assign(new Error('mock-note\npeanut', { cause: new Error('weight 83.7') }), { code: 'ECONNRESET', phone: '+919812345678' }));
        res.end();
      }, 100);
    });
    await request(server).post(SEND).send({ phone: '+919812345678' });
    server.close();
    const logged = entry('request errored')!;
    expect(Object.keys(logged.err).sort()).toEqual(['code', 'name', 'stack']);
    expect(logged.err).toMatchObject({ name: 'Error', code: 'ECONNRESET' });
    expectNothingPrivate(lines.join(''));
  });
});

describe('safeError', () => {
  it('does not trust odd values', () => {
    expect(safeError('+919812345678')).toEqual({ name: 'NotAnError' });
    expect(safeError(null)).toEqual({ name: 'NotAnError' });
    expect(safeError({ name: 'peanut allergy', code: 919812345678, stack: 'mock-note' })).toEqual({ name: 'Error' });
    expect(safeError({ name: 'E', code: '+919812345678' })).toEqual({ name: 'E' });
  });

  it('a message that was changed later does not bring the old one into the log', () => {
    const err = new Error('peanut\nmock-note');
    err.message = 'changed';
    expectNothingPrivate(JSON.stringify(safeError(err)));
    expect(safeError(err).stack).toMatch(/^\s+at /);
  });
});
