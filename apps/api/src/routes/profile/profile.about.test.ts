import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { createApp } from '../../app.js';
import { UserModel } from '../../models/User.js';
import { ProfileModel } from '../../models/Profile.js';
import { readProfile } from '../../services/profile/profileStore.js';
import { clearMongoCollections, startMongoMemory, stopMongoMemory } from '../../test/mongoMemory.js';
import { ConsoleSmsProvider } from '../../services/sms/SmsProvider.js';
import { MockGoalParser } from '../../services/goal/GoalParser.js';
import { MockGoogleVerifier } from '../../services/google/GoogleVerifier.js';
import { signAccessToken } from '../auth/jwtUtils.js';

const JWT_SECRET = 'test-jwt-secret-32-characters-long!!';
// 64-char hex test key (not a real secret)
const TEST_ENCRYPTION_KEY = 'a'.repeat(64);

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
    healthEncryptionKey: TEST_ENCRYPTION_KEY,
  });
}

async function seedUser(phone: string) {
  const user = await UserModel.create({ phone, role: 'user', tokenVersion: 0 });
  const token = signAccessToken(user._id.toString(), 'user', JWT_SECRET);
  return { user, token };
}

async function seedFullProfile(userId: string) {
  return ProfileModel.create({
    userId,
    mainGoal: 'build_muscle',
    addOns: ['more_protein'],
    age: 27,
    sex: 'male',
    heightCm: 170,
    weightKg: 72,
    activityLevel: 'active',
    workoutDaysPerWeek: 4,
    dietType: 'nonveg',
    allergens: [],
    dislikes: [],
    foodStyle: 'home',
    region: 'pan_indian',
    weeklyBudgetInr: 2000,
    householdSize: 2,
    treatMealsPerWeek: 1,
    healthEligible: true,
  });
}

beforeAll(startMongoMemory, 300_000);
afterEach(clearMongoCollections);
afterAll(stopMongoMemory);

// ─── PUT /profile/body ──────────────────────────────────────────────────────

describe('PUT /profile/body', () => {
  it('saves body fields and returns them', async () => {
    const app = buildTestApp();
    const { token } = await seedUser('+916610000001');
    // Need a profile with mainGoal first
    await request(app)
      .put('/api/v1/profile/goals')
      .set('Authorization', `Bearer ${token}`)
      .send({ mainGoal: 'build_muscle', addOns: [] });

    const res = await request(app)
      .put('/api/v1/profile/body')
      .set('Authorization', `Bearer ${token}`)
      .send({ age: 27, sex: 'male', heightCm: 170, weightKg: 72 });

    expect(res.status).toBe(200);
    expect(res.body.age).toBe(27);
    expect(res.body.sex).toBe('male');
    expect(res.body.heightCm).toBe(170);
    expect(res.body.weightKg).toBe(72);
  });

  it('rejects age under 18', async () => {
    const app = buildTestApp();
    const { token } = await seedUser('+916610000002');
    const res = await request(app)
      .put('/api/v1/profile/body')
      .set('Authorization', `Bearer ${token}`)
      .send({ age: 16, sex: 'female', heightCm: 160, weightKg: 55 });
    expect(res.status).toBe(400);
  });

  it('accepts "other" as gender', async () => {
    const app = buildTestApp();
    const { user, token } = await seedUser('+916610000021');
    await seedFullProfile(user._id.toString());
    const res = await request(app)
      .put('/api/v1/profile/body')
      .set('Authorization', `Bearer ${token}`)
      .send({ age: 27, sex: 'other', heightCm: 170, weightKg: 72 });
    expect(res.status).toBe(200);
    expect(res.body.sex).toBe('other');
  });

  it.each([
    ['a new gender clears a passed health check', '+916610000022', true, 'female', undefined],
    ['the same gender keeps a passed health check', '+916610000023', true, 'male', true],
    ['a new gender does not clear "not eligible"', '+916610000024', false, 'female', false],
  ])('%s', async (_name, phone, before, sex, after) => {
    const app = buildTestApp();
    const { user, token } = await seedUser(phone);
    await seedFullProfile(user._id.toString());
    await ProfileModel.updateOne({ userId: user._id }, { $set: { healthEligible: before } });

    const res = await request(app)
      .put('/api/v1/profile/body')
      .set('Authorization', `Bearer ${token}`)
      .send({ age: 27, sex, heightCm: 170, weightKg: 72 });

    expect(res.status).toBe(200);
    expect(res.body.healthEligible).toBe(after);
  });

  it('returns 401 without token', async () => {
    const app = buildTestApp();
    const res = await request(app)
      .put('/api/v1/profile/body')
      .send({ age: 25, sex: 'male', heightCm: 170, weightKg: 70 });
    expect(res.status).toBe(401);
  });
});

// ─── PUT /profile/activity ──────────────────────────────────────────────────

describe('PUT /profile/activity', () => {
  it('saves activity fields', async () => {
    const app = buildTestApp();
    const { user, token } = await seedUser('+916610000003');
    await seedFullProfile(user._id.toString());

    const res = await request(app)
      .put('/api/v1/profile/activity')
      .set('Authorization', `Bearer ${token}`)
      .send({ activityLevel: 'active', workoutDaysPerWeek: 5 });

    expect(res.status).toBe(200);
    expect(res.body.activityLevel).toBe('active');
    expect(res.body.workoutDaysPerWeek).toBe(5);
  });

  it('rejects invalid activity level', async () => {
    const app = buildTestApp();
    const { token } = await seedUser('+916610000004');
    const res = await request(app)
      .put('/api/v1/profile/activity')
      .set('Authorization', `Bearer ${token}`)
      .send({ activityLevel: 'extreme', workoutDaysPerWeek: 3 });
    expect(res.status).toBe(400);
  });
});

// ─── PUT /profile/food-habits ───────────────────────────────────────────────

describe('PUT /profile/food-habits', () => {
  it('saves food habits including jain diet type', async () => {
    const app = buildTestApp();
    const { user, token } = await seedUser('+916610000005');
    await seedFullProfile(user._id.toString());

    const res = await request(app)
      .put('/api/v1/profile/food-habits')
      .set('Authorization', `Bearer ${token}`)
      .send({ dietType: 'jain', allergens: ['peanut'], dislikes: [], foodStyle: 'home', region: 'gujarati' });

    expect(res.status).toBe(200);
    expect(res.body.dietType).toBe('jain');
    expect(res.body.allergens).toContain('peanut');
  });
});

// ─── PUT /profile/budget ────────────────────────────────────────────────────

describe('PUT /profile/budget', () => {
  it('saves budget and household', async () => {
    const app = buildTestApp();
    const { user, token } = await seedUser('+916610000006');
    await seedFullProfile(user._id.toString());

    const res = await request(app)
      .put('/api/v1/profile/budget')
      .set('Authorization', `Bearer ${token}`)
      .send({ weeklyBudgetInr: 1500, householdSize: 3, treatMealsPerWeek: 2 });

    expect(res.status).toBe(200);
    expect(res.body.weeklyBudgetInr).toBe(1500);
    expect(res.body.householdSize).toBe(3);
    expect(res.body.treatMealsPerWeek).toBe(2);
  });

  it('rejects treatMealsPerWeek > 2', async () => {
    const app = buildTestApp();
    const { token } = await seedUser('+916610000007');
    const res = await request(app)
      .put('/api/v1/profile/budget')
      .set('Authorization', `Bearer ${token}`)
      .send({ weeklyBudgetInr: 1500, householdSize: 2, treatMealsPerWeek: 3 });
    expect(res.status).toBe(400);
  });
});

// ─── POST /profile/health-check ─────────────────────────────────────────────

describe('POST /profile/health-check', () => {
  it('returns eligible=true when nothing on the list applies', async () => {
    const app = buildTestApp();
    const { user, token } = await seedUser('+916610000008');
    await seedFullProfile(user._id.toString());

    const res = await request(app)
      .post('/api/v1/profile/health-check')
      .set('Authorization', `Bearer ${token}`)
      .send({ anyApply: false });

    expect(res.status).toBe(200);
    expect(res.body.eligible).toBe(true);
    expect(res.body.doctorMessage).toBe(false);
  });

  it('returns eligible=false and doctorMessage=true when something on the list applies', async () => {
    const app = buildTestApp();
    const { user, token } = await seedUser('+916610000009');
    await seedFullProfile(user._id.toString());

    const res = await request(app)
      .post('/api/v1/profile/health-check')
      .set('Authorization', `Bearer ${token}`)
      .send({ anyApply: true });

    expect(res.status).toBe(200);
    expect(res.body.eligible).toBe(false);
    expect(res.body.doctorMessage).toBe(true);
  });

  it('saves only the yes/no result, no answers', async () => {
    const app = buildTestApp();
    const { user, token } = await seedUser('+916610000010');
    await seedFullProfile(user._id.toString());

    await request(app)
      .post('/api/v1/profile/health-check')
      .set('Authorization', `Bearer ${token}`)
      .send({ anyApply: true });

    // `select: false` means we must explicitly include the field
    const dbRecord = await ProfileModel.findOne({ userId: user._id }).select('+healthAnswersEncrypted');
    expect((await readProfile(user._id.toString()))?.healthEligible).toBe(false);
    expect(dbRecord?.healthAnswersEncrypted).toBeUndefined();
  });

  it('refuses the name of a condition', async () => {
    const app = buildTestApp();
    const { token } = await seedUser('+916610000026');
    const res = await request(app)
      .post('/api/v1/profile/health-check')
      .set('Authorization', `Bearer ${token}`)
      .send({ anyApply: true, hasPcos: true });
    expect(res.status).toBe(400);
  });

  it('returns 400 for missing fields', async () => {
    const app = buildTestApp();
    const { token } = await seedUser('+916610000011');
    const res = await request(app)
      .post('/api/v1/profile/health-check')
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(res.status).toBe(400);
  });
});

// ─── PUT /profile/consents ──────────────────────────────────────────────────

describe('PUT /profile/consents', () => {
  it('saves consents, marks aboutYouComplete, and computes targets', async () => {
    const app = buildTestApp();
    const { user, token } = await seedUser('+916610000012');
    await seedFullProfile(user._id.toString());

    const res = await request(app)
      .put('/api/v1/profile/consents')
      .set('Authorization', `Bearer ${token}`)
      .send({ dataProcessing: true });

    expect(res.status).toBe(200);
    expect(res.body.aboutYouComplete).toBe(true);
    expect(res.body.targets).toBeDefined();
    expect(res.body.targets.calories).toBeGreaterThan(0);
    expect(res.body.targets.protein).toBeGreaterThan(0);
  });

  it('computes real targets when the goal has add-ons that do not change protein', async () => {
    const app = buildTestApp();
    const { user, token } = await seedUser('+916610000015');
    await seedFullProfile(user._id.toString());
    await ProfileModel.updateOne(
      { userId: user._id },
      { $set: { addOns: ['budget', 'quick_meals', 'home_style', 'more_protein'] } },
    );

    const res = await request(app)
      .put('/api/v1/profile/consents')
      .set('Authorization', `Bearer ${token}`)
      .send({ dataProcessing: true });

    expect(res.status).toBe(200);
    // Same as more_protein alone (72 kg, 170 cm, build muscle + 0.2 g/kg = 1.8 g/kg).
    expect(res.body.targets.protein).toBe(Math.round(1.8 * 72));
    expect(Number.isFinite(res.body.targets.carbs)).toBe(true);
    // The other add-ons are kept for the planner.
    expect(res.body.addOns).toEqual(['budget', 'quick_meals', 'home_style', 'more_protein']);
  });

  it('returns 400 when the health check is not answered', async () => {
    const app = buildTestApp();
    const { user, token } = await seedUser('+916610000025');
    await seedFullProfile(user._id.toString());
    await ProfileModel.updateOne({ userId: user._id }, { $unset: { healthEligible: 1 } });

    const res = await request(app)
      .put('/api/v1/profile/consents')
      .set('Authorization', `Bearer ${token}`)
      .send({ dataProcessing: true });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('HEALTH_CHECK_REQUIRED');
  });

  it('returns 403 when user is not eligible', async () => {
    const app = buildTestApp();
    const { user, token } = await seedUser('+916610000013');
    await ProfileModel.create({
      userId: user._id,
      mainGoal: 'lose',
      addOns: [],
      healthEligible: false,
    });

    const res = await request(app)
      .put('/api/v1/profile/consents')
      .set('Authorization', `Bearer ${token}`)
      .send({ dataProcessing: true });

    expect(res.status).toBe(403);
  });

  it('returns 400 when consent is false', async () => {
    const app = buildTestApp();
    const { user, token } = await seedUser('+916610000014');
    await seedFullProfile(user._id.toString());

    const res = await request(app)
      .put('/api/v1/profile/consents')
      .set('Authorization', `Bearer ${token}`)
      .send({ dataProcessing: false });

    expect(res.status).toBe(400);
  });
});

// ─── GET /profile/targets ───────────────────────────────────────────────────

describe('GET /profile/targets', () => {
  it('returns targets and mealSplit for eligible complete profile', async () => {
    const app = buildTestApp();
    const { user, token } = await seedUser('+916610000015');
    await seedFullProfile(user._id.toString());

    // Complete the consents step to trigger target computation
    await request(app)
      .put('/api/v1/profile/consents')
      .set('Authorization', `Bearer ${token}`)
      .send({ dataProcessing: true });

    const res = await request(app)
      .get('/api/v1/profile/targets')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.targets.calories).toBeGreaterThan(0);
    expect(res.body.mealSplit.breakfast).toBeDefined();
    expect(res.body.mealSplit.lunch).toBeDefined();
    expect(res.body.mealSplit.snack).toBeDefined();
    expect(res.body.mealSplit.dinner).toBeDefined();
  });

  it('returns 403 for not-eligible user', async () => {
    const app = buildTestApp();
    const { user, token } = await seedUser('+916610000016');
    await ProfileModel.create({
      userId: user._id,
      mainGoal: 'lose',
      addOns: [],
      healthEligible: false,
      aboutYouComplete: true,
    });

    const res = await request(app)
      .get('/api/v1/profile/targets')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(403);
  });

  it('worked example: male 27 170cm 72kg active build_muscle → 2820 kcal / 115g protein / 78g fat / 414g carbs', async () => {
    const app = buildTestApp();
    const { user, token } = await seedUser('+916610000017');
    await ProfileModel.create({
      userId: user._id,
      mainGoal: 'build_muscle',
      addOns: [],
      age: 27,
      sex: 'male',
      heightCm: 170,
      weightKg: 72,
      activityLevel: 'active',
      workoutDaysPerWeek: 4,
      dietType: 'nonveg',
      allergens: [],
      dislikes: [],
      foodStyle: 'home',
      region: 'pan_indian',
      weeklyBudgetInr: 2000,
      householdSize: 2,
      treatMealsPerWeek: 1,
      healthEligible: true,
    });

    await request(app)
      .put('/api/v1/profile/consents')
      .set('Authorization', `Bearer ${token}`)
      .send({ dataProcessing: true });

    const res = await request(app)
      .get('/api/v1/profile/targets')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    const { calories, protein, fat, carbs } = res.body.targets as { calories: number; protein: number; fat: number; carbs: number };
    // BMR=1652.5, TDEE=2561, +10% build_muscle (cap 300)=2820 kcal, 1.6g/kg protein=115g, fat=25%=78g, carbs=414g
    expect(calories).toBe(2820);
    expect(protein).toBe(115);
    expect(fat).toBe(78);
    expect(carbs).toBe(414);
  });
});

// ─── POST /profile/weights ──────────────────────────────────────────────────

describe('POST /profile/weights', () => {
  it('saves today\'s weight in the log', async () => {
    const app = buildTestApp();
    const { user, token } = await seedUser('+916610000018');
    await seedFullProfile(user._id.toString());
    await request(app).put('/api/v1/profile/consents').set('Authorization', `Bearer ${token}`).send({ dataProcessing: true });

    const res = await request(app)
      .post('/api/v1/profile/weights')
      .set('Authorization', `Bearer ${token}`)
      .send({ weightKg: 71.5 });

    expect(res.status).toBe(200);
    expect(res.body.weights).toHaveLength(1);
    expect(res.body.weights[0].weightKg).toBe(71.5);
  });
});
