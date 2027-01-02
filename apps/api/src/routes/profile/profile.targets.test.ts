import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { calculateTargets } from '@eat2goal/shared';
import { createApp } from '../../app.js';
import { ProfileModel } from '../../models/Profile.js';
import { UserModel } from '../../models/User.js';
import { MockGoalParser } from '../../services/goal/GoalParser.js';
import { MockGoogleVerifier } from '../../services/google/GoogleVerifier.js';
import { ConsoleSmsProvider } from '../../services/sms/SmsProvider.js';
import { clearMongoCollections, startMongoMemory, stopMongoMemory } from '../../test/mongoMemory.js';
import { signAccessToken } from '../auth/jwtUtils.js';

const JWT_SECRET = 'test-jwt-secret-32-characters-long!!';
/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

const app = createApp({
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

beforeAll(startMongoMemory, 300_000);
afterEach(clearMongoCollections);
afterAll(stopMongoMemory);

const BODY = { age: 30, sex: 'male', heightCm: 172, weightKg: 70 };
const ACTIVITY = { activityLevel: 'light', workoutDaysPerWeek: 2 };
let phone = 0;

/** A made-up user who finished About you. The targets come from the real calculation. */
async function newUser(extra: Record<string, unknown> = {}) {
  const user = await UserModel.create({ phone: `+91660${String(++phone).padStart(7, '0')}`, role: 'user', tokenVersion: 0 });
  const answers = { ...BODY, ...ACTIVITY, mainGoal: 'eat_healthy', ...extra } as Json;
  const { floorApplied, ...targets } = calculateTargets({
    sex: answers.sex, weightKg: answers.weightKg, heightCm: answers.heightCm, age: answers.age,
    activity: answers.activityLevel, mainGoal: answers.mainGoal, addOns: [], indianAdjustment: false,
  });
  void floorApplied;
  await ProfileModel.create({
    userId: user._id, addOns: [], dietType: 'veg', allergens: [], dislikes: [], foodStyle: 'home', region: 'pan_indian',
    weeklyBudgetInr: 3000, householdSize: 1, treatMealsPerWeek: 0, healthEligible: true, dataProcessingConsent: true,
    aboutYouComplete: true, targets, ...answers,
  });
  const token = signAccessToken(user._id.toString(), 'user', JWT_SECRET);
  const call = (method: 'get' | 'put', path: string, body?: object) => {
    const r = request(app)[method](`/api/v1/profile${path}`).set('Authorization', `Bearer ${token}`);
    return body ? r.send(body) : r;
  };
  return { id: user._id.toString(), call, base: targets.calories, protein: targets.protein, targets: async () => (await call('get', '/targets')).body as Json };
}
const expectError = (response: { status: number; body: Json }, status: number, code: string) =>
  expect([response.status, response.body.error?.code], JSON.stringify(response.body)).toEqual([status, code]);

describe('PUT /profile/calories', () => {
  it('needs a login', async () => {
    expect((await request(app).put('/api/v1/profile/calories').send({ calories: 2000 })).status).toBe(401);
  });

  it('saves a change within 10%: protein stays, fat and carbs follow, and it is there on the next load', async () => {
    const user = await newUser();
    const { calorieRange, targets: before } = await user.targets();
    const saved = await user.call('put', '/calories', { calories: calorieRange.max });
    expect(saved.status).toBe(200);
    expect(saved.body.targets).toMatchObject({ calories: calorieRange.max, protein: before.protein });
    expect(saved.body.targets.fat).toBe(Math.round((calorieRange.max * 0.25) / 9));
    expect(saved.body.targets.carbs).toBeGreaterThan(before.carbs);
    expect(await user.targets()).toEqual(saved.body);
  });

  it('refuses more than 10% up or down', async () => {
    const user = await newUser();
    const { calorieRange } = await user.targets();
    expectError(await user.call('put', '/calories', { calories: calorieRange.max + 1 }), 400, 'CALORIES_OUT_OF_RANGE');
    expectError(await user.call('put', '/calories', { calories: calorieRange.min - 1 }), 400, 'CALORIES_OUT_OF_RANGE');
    expect((await user.targets()).targets.calories).toBe(user.base);
  });

  it('the 10% is always measured from the calculated target, so changes never add up', async () => {
    const user = await newUser();
    const { calorieRange } = await user.targets();
    await user.call('put', '/calories', { calories: calorieRange.max });
    expect((await user.targets()).calorieRange).toEqual(calorieRange);
    expectError(await user.call('put', '/calories', { calories: calorieRange.max + 10 }), 400, 'CALORIES_OUT_OF_RANGE');
  });

  it('never goes below the calorie floor', async () => {
    const user = await newUser({ sex: 'female', age: 60, heightCm: 150, weightKg: 45, activityLevel: 'sitting', mainGoal: 'lose' });
    expect((await user.targets()).calorieRange).toMatchObject({ base: 1200, min: 1200, floor: 1200 });
    const refused = await user.call('put', '/calories', { calories: 1190 });
    expectError(refused, 400, 'CALORIES_BELOW_FLOOR');
    expect(refused.body.error.message).toMatch(/1200 kcal is the lowest amount we plan for you/);
    expect((await user.call('put', '/calories', { calories: 1200 })).status).toBe(200);
  });

  it('refuses a bad body, and a user who is out of scope', async () => {
    const user = await newUser();
    for (const body of [{}, { calories: '2000' }, { calories: 2000.5 }, { calories: user.base, protein: 10 }]) {
      expectError(await user.call('put', '/calories', body), 400, 'INVALID_BODY');
    }
    const other = await newUser({ healthEligible: false });
    expectError(await other.call('put', '/calories', { calories: other.base }), 403, 'NOT_ELIGIBLE');
  });
});

describe('when weight, goal or activity changes later', () => {
  it.each([
    ['weight', '/body', { ...BODY, weightKg: 74 }],
    ['activity', '/activity', { ...ACTIVITY, activityLevel: 'active' }],
    ['goal', '/goals', { mainGoal: 'gain', addOns: [] }],
  ])('%s: calculates again and keeps a change that still fits', async (_name, path, body) => {
    const user = await newUser();
    await user.call('put', '/calories', { calories: user.base + 50 });
    expect((await user.call('put', path, body)).status).toBe(200);
    const after = await user.targets();
    expect(after.calorieRange.base).not.toBe(user.base);
    expect(after.targets.calories).toBe(after.calorieRange.base + 50);
    expect(after.calorieChangeReset).toBeUndefined();
  });

  it('removes a change that is now more than 10%, and says so until the user saves calories', async () => {
    const user = await newUser({ weightKg: 110 });
    const { calorieRange } = await user.targets();
    await user.call('put', '/calories', { calories: calorieRange.max });
    await user.call('put', '/body', { ...BODY, weightKg: 60 });
    const after = await user.targets();
    expect(after).toMatchObject({ calorieChangeReset: true, targets: { calories: after.calorieRange.base } });

    // Another answer does not hide the message. Saving calories does.
    await user.call('put', '/activity', ACTIVITY);
    expect((await user.targets()).calorieChangeReset).toBe(true);
    await user.call('put', '/calories', { calories: after.calorieRange.base });
    expect((await user.targets()).calorieChangeReset).toBeUndefined();
  });

  it('removes a lower target that would now be below the floor', async () => {
    const user = await newUser({ age: 60, weightKg: 70, activityLevel: 'sitting' });
    const { calorieRange } = await user.targets();
    expect(calorieRange.min).toBeGreaterThan(1500);
    await user.call('put', '/calories', { calories: calorieRange.min });
    await user.call('put', '/goals', { mainGoal: 'lose', addOns: [] });
    const after = await user.targets();
    expect(after.targets.calories - (calorieRange.base - calorieRange.min)).toBeLessThan(1500);
    expect(after).toMatchObject({ calorieChangeReset: true, targets: { calories: after.calorieRange.base } });
  });

  it('a profile without a change just gets the new numbers, with no message', async () => {
    const user = await newUser();
    await user.call('put', '/body', { ...BODY, weightKg: 90 });
    const after = await user.targets();
    expect(after.targets.calories).toBeGreaterThan(user.base);
    expect(after.calorieChangeReset).toBeUndefined();
  });

  it('does not make targets before About you is finished', async () => {
    const user = await newUser({ targets: undefined, aboutYouComplete: false });
    expect((await user.call('put', '/body', BODY)).body.targets).toBeUndefined();
  });
});

describe('PUT /profile/budget minimum', () => {
  const budget = (weeklyBudgetInr: unknown, householdSize = 4) => ({ weeklyBudgetInr, householdSize, treatMealsPerWeek: 0 });

  it('needs Rs 500 for each person', async () => {
    const user = await newUser();
    const refused = await user.call('put', '/budget', budget(1900));
    expectError(refused, 400, 'BUDGET_TOO_LOW');
    expect(refused.body.error.message).toBe('Choose at least Rs 2,000 a week for 4 people.');
    expect((await user.call('put', '/budget', budget(2000))).body.weeklyBudgetInr).toBe(2000);
    expect((await user.call('get', '/')).body.weeklyBudgetInr).toBe(2000);
  });

  it.each([499, 50001, 1000.5, '2000', null])('refuses the budget %s', async (value) => {
    expectError(await (await newUser()).call('put', '/budget', budget(value, 1)), 400, 'INVALID_BODY');
  });

  it('an older, lower budget still opens and can be sent again, but not changed to another low one', async () => {
    const user = await newUser({ weeklyBudgetInr: 1200, householdSize: 4 });
    const profile = await user.call('get', '/');
    expect([profile.status, profile.body.weeklyBudgetInr]).toEqual([200, 1200]);
    expect((await user.targets()).targets.calories).toBe(user.base);
    expect((await user.call('put', '/budget', { ...budget(1200), treatMealsPerWeek: 1 })).status).toBe(200);
    expectError(await user.call('put', '/budget', budget(1300)), 400, 'BUDGET_TOO_LOW');
  });
});
