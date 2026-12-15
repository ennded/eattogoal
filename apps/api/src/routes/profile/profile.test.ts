import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { createApp } from '../../app.js';
import { UserModel } from '../../models/User.js';
import { ProfileModel } from '../../models/Profile.js';
import { clearMongoCollections, startMongoMemory, stopMongoMemory } from '../../test/mongoMemory.js';
import { ConsoleSmsProvider } from '../../services/sms/SmsProvider.js';
import { MockGoalParser } from '../../services/goal/GoalParser.js';
import { MockGoogleVerifier } from '../../services/google/GoogleVerifier.js';
import { signAccessToken } from '../auth/jwtUtils.js';

const JWT_SECRET = 'test-jwt-secret-32-characters-long!!';

function buildTestApp() {
  return createApp({
    webOrigin: 'http://localhost:5173',
    logger: pino({ level: 'silent' }),
    isProduction: false,
    jwtSecret: JWT_SECRET,
    jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!',
    otpSecret: 'test-otp-secret-16c',
    smsProvider: new ConsoleSmsProvider(),
    goalParser: new MockGoalParser(),
    googleVerifier: new MockGoogleVerifier(),
    healthEncryptionKey: 'a'.repeat(64),
  });
}

async function seedUser(phone: string) {
  const user = await UserModel.create({ phone, role: 'user', tokenVersion: 0 });
  const token = signAccessToken(user._id.toString(), 'user', JWT_SECRET);
  return { user, token };
}

beforeAll(startMongoMemory, 300_000);
afterEach(clearMongoCollections);
afterAll(stopMongoMemory);

describe('POST /profile/custom-goal', () => {
  it('parses a lose-weight goal and returns ok safety', async () => {
    const app = buildTestApp();
    const { token } = await seedUser('+916600000020');
    const res = await request(app)
      .post('/api/v1/profile/custom-goal')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'I want to lose weight and eat home-cooked food' });
    expect(res.status).toBe(200);
    expect(res.body.mainGoal).toBe('lose');
    expect(res.body.addOns).toContain('home_style');
    expect(res.body.safety).toBe('ok');
  });

  it('returns see_doctor for a medical keyword', async () => {
    const app = buildTestApp();
    const { token } = await seedUser('+916600000021');
    const res = await request(app)
      .post('/api/v1/profile/custom-goal')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'I have diabetes and want to lose weight' });
    expect(res.status).toBe(200);
    expect(res.body.safety).toBe('see_doctor');
  });

  it('returns adjusted for a too-aggressive target', async () => {
    const app = buildTestApp();
    const { token } = await seedUser('+916600000022');
    // "reach 60 kg in 4 weeks" → targetWeightKg=60 (≥45), loss=30kg, 30/4=7.5 kg/week > 1 → adjusted
    const res = await request(app)
      .post('/api/v1/profile/custom-goal')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'lose weight reach 60 kg in 4 weeks', currentWeightKg: 90 });
    expect(res.status).toBe(200);
    expect(res.body.safety).toBe('adjusted');
  });

  it('returns 401 without token', async () => {
    const app = buildTestApp();
    const res = await request(app)
      .post('/api/v1/profile/custom-goal')
      .send({ text: 'lose weight' });
    expect(res.status).toBe(401);
  });
});

describe('PUT /profile/goals', () => {
  it('saves goals and returns them', async () => {
    const app = buildTestApp();
    const { token } = await seedUser('+916600000023');
    const res = await request(app)
      .put('/api/v1/profile/goals')
      .set('Authorization', `Bearer ${token}`)
      .send({ mainGoal: 'eat_healthy', addOns: ['quick_meals', 'budget'] });
    expect(res.status).toBe(200);
    expect(res.body.mainGoal).toBe('eat_healthy');
    expect(res.body.addOns).toEqual(expect.arrayContaining(['quick_meals', 'budget']));
  });

  it('overwrites goals on second call', async () => {
    const app = buildTestApp();
    const { token } = await seedUser('+916600000024');
    await request(app)
      .put('/api/v1/profile/goals')
      .set('Authorization', `Bearer ${token}`)
      .send({ mainGoal: 'lose', addOns: [] });
    const res = await request(app)
      .put('/api/v1/profile/goals')
      .set('Authorization', `Bearer ${token}`)
      .send({ mainGoal: 'build_muscle', addOns: ['more_protein'] });
    expect(res.status).toBe(200);
    expect(res.body.mainGoal).toBe('build_muscle');
    const count = await ProfileModel.countDocuments();
    expect(count).toBe(1);
  });

  it('returns 400 for missing mainGoal', async () => {
    const app = buildTestApp();
    const { token } = await seedUser('+916600000025');
    const res = await request(app)
      .put('/api/v1/profile/goals')
      .set('Authorization', `Bearer ${token}`)
      .send({ addOns: [] });
    expect(res.status).toBe(400);
  });

  it('returns 400 for more than 2 add-ons', async () => {
    const app = buildTestApp();
    const { token } = await seedUser('+916600000026');
    const res = await request(app)
      .put('/api/v1/profile/goals')
      .set('Authorization', `Bearer ${token}`)
      .send({ mainGoal: 'lose', addOns: ['more_protein', 'budget', 'quick_meals'] });
    expect(res.status).toBe(400);
  });
});

describe('GET /profile', () => {
  it('returns saved profile', async () => {
    const app = buildTestApp();
    const { user, token } = await seedUser('+916600000027');
    await ProfileModel.create({ userId: user._id, mainGoal: 'gain', addOns: ['more_protein'] });
    const res = await request(app)
      .get('/api/v1/profile')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.mainGoal).toBe('gain');
  });

  it('returns 404 when no profile exists', async () => {
    const app = buildTestApp();
    const { token } = await seedUser('+916600000028');
    const res = await request(app)
      .get('/api/v1/profile')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(404);
  });
});
