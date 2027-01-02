import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { Types } from 'mongoose';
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

beforeAll(startMongoMemory, 300_000);
afterEach(clearMongoCollections);
afterAll(stopMongoMemory);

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

async function seedUserWithProfile(extra: Record<string, unknown> = {}) {
  const user = await UserModel.create({ phone: `+9177000${Date.now() % 100000}`, role: 'user', tokenVersion: 0 });
  const token = signAccessToken(user._id.toString(), 'user', JWT_SECRET);
  await ProfileModel.create({
    userId: user._id,
    mainGoal: 'eat_healthy',
    addOns: [],
    age: 30,
    sex: 'female',
    heightCm: 160,
    weightKg: 60,
    activityLevel: 'light',
    workoutDaysPerWeek: 2,
    dietType: 'veg',
    allergens: [],
    dislikes: [],
    foodStyle: 'home',
    region: 'pan_indian',
    weeklyBudgetInr: 2000,
    householdSize: 1,
    treatMealsPerWeek: 1,
    healthEligible: true,
    ...extra,
  });
  return { user, token };
}

describe('GET /profile: pinned meals and the "I avoid" list', () => {
  it('returns both lists empty for a new profile', async () => {
    const { token } = await seedUserWithProfile();
    const response = await request(buildTestApp()).get('/api/v1/profile').set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(200);
    expect(response.body.pinnedMeals).toEqual([]);
    expect(response.body.avoidFoodIds).toEqual([]);
  });

  it('returns saved pins and avoided foods as plain ids', async () => {
    const recipeId = new Types.ObjectId();
    const foodId = new Types.ObjectId();
    const { token } = await seedUserWithProfile({
      pinnedMeals: [{ recipeId, weekday: 2, slot: 'dinner' }],
      avoidFoodIds: [foodId],
    });
    const response = await request(buildTestApp()).get('/api/v1/profile').set('Authorization', `Bearer ${token}`);
    expect(response.body.pinnedMeals).toEqual([{ recipeId: recipeId.toString(), weekday: 2, slot: 'dinner' }]);
    expect(response.body.avoidFoodIds).toEqual([foodId.toString()]);
  });

  it('needs a login', async () => {
    const response = await request(buildTestApp()).get('/api/v1/profile');
    expect(response.status).toBe(401);
  });

  it('only returns the lists of the logged-in user', async () => {
    const mine = await seedUserWithProfile({ avoidFoodIds: [new Types.ObjectId()] });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const other = await seedUserWithProfile({ avoidFoodIds: [new Types.ObjectId(), new Types.ObjectId()] });
    const response = await request(buildTestApp()).get('/api/v1/profile').set('Authorization', `Bearer ${mine.token}`);
    expect(response.body.avoidFoodIds).toHaveLength(1);
    expect(other.user._id.toString()).not.toBe(mine.user._id.toString());
  });
});

describe('PUT /profile/region', () => {
  const put = (token: string, body: object) => request(buildTestApp()).put('/api/v1/profile/region').set('Authorization', `Bearer ${token}`).send(body);

  it('changes only the region', async () => {
    const { user, token } = await seedUserWithProfile({ allergens: ['peanut'], dietType: 'jain' });
    const { region: oldRegion, ...before } = (await readProfile(user._id.toString()))!;
    const response = await put(token, { region: 'south_indian' });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ region: 'south_indian', allergens: ['peanut'], dietType: 'jain' });
    const { region, ...after } = (await readProfile(user._id.toString()))!;
    expect([oldRegion, region]).toEqual(['pan_indian', 'south_indian']);
    expect(after).toEqual(before);
  });

  it('takes only the regions a user can pick, needs a login and a profile', async () => {
    const { user, token } = await seedUserWithProfile();
    for (const region of ['pan_indian', 'bengali', 'mars', undefined]) expect((await put(token, { region })).status).toBe(400);
    expect((await ProfileModel.findOne({ userId: user._id }))?.region).toBe('pan_indian'); // an older choice is kept
    for (const region of ['west_indian', 'east_indian']) expect((await put(token, { region })).body.region).toBe(region);
    expect((await request(buildTestApp()).put('/api/v1/profile/region').send({ region: 'north_indian' })).status).toBe(401);
    await ProfileModel.deleteMany({});
    expect((await put(token, { region: 'north_indian' })).status).toBe(404);
  });
});

describe('About you saves keep the planner lists', () => {
  const saves: Array<[string, Record<string, unknown>]> = [
    ['body', { age: 31, sex: 'female', heightCm: 162, weightKg: 61 }],
    ['activity', { activityLevel: 'active', workoutDaysPerWeek: 4 }],
    ['food-habits', { dietType: 'veg', allergens: [], dislikes: ['karela'], foodStyle: 'home', region: 'maharashtrian' }],
    ['budget', { weeklyBudgetInr: 2500, householdSize: 2, treatMealsPerWeek: 1 }],
  ];

  it.each(saves)('PUT /profile/%s does not remove pinned meals or avoided foods', async (route, body) => {
    const recipeId = new Types.ObjectId();
    const foodId = new Types.ObjectId();
    const { token, user } = await seedUserWithProfile({
      pinnedMeals: [{ recipeId, weekday: 0, slot: 'breakfast' }],
      avoidFoodIds: [foodId],
    });
    const response = await request(buildTestApp()).put(`/api/v1/profile/${route}`).set('Authorization', `Bearer ${token}`).send(body);
    expect(response.status).toBe(200);

    const saved = await readProfile(user._id.toString());
    expect(saved?.pinnedMeals).toHaveLength(1);
    expect(saved?.pinnedMeals[0]?.recipeId.toString()).toBe(recipeId.toString());
    expect(saved?.avoidFoodIds.map(String)).toEqual([foodId.toString()]);
  });
});
