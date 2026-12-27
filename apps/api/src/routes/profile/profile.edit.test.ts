import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import type { Express } from 'express';
import { calculateTargets } from '@eat2goal/shared';
import { createApp } from '../../app.js';
import { FoodModel } from '../../models/Food.js';
import { ProfileModel } from '../../models/Profile.js';
import { UserModel } from '../../models/User.js';
import { MockGoalParser } from '../../services/goal/GoalParser.js';
import { MockGoogleVerifier } from '../../services/google/GoogleVerifier.js';
import { ConsoleSmsProvider } from '../../services/sms/SmsProvider.js';
import { clearMongoCollections, startMongoMemory, stopMongoMemory } from '../../test/mongoMemory.js';
import { signAccessToken } from '../auth/jwtUtils.js';

// Editing the profile, the weight log and the food search. Mock users only.

const JWT_SECRET = 'test-jwt-secret-32-characters-long!!';
/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

let clock: Date;
let logLines: string[];
let app: Express;

beforeAll(startMongoMemory, 300_000);
beforeEach(() => {
  clock = new Date('2026-12-07T06:00:00Z');
  logLines = [];
  app = createApp({
    webOrigin: 'http://localhost:5173',
    logger: pino({ level: 'info' }, { write: (line: string) => void logLines.push(line) }),
    isProduction: false,
    jwtSecret: JWT_SECRET,
    jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!',
    otpSecret: 'test-otp-secret-16c',
    smsProvider: new ConsoleSmsProvider(),
    goalParser: new MockGoalParser(),
    googleVerifier: new MockGoogleVerifier(),
    healthEncryptionKey: 'a'.repeat(64),
    now: () => clock,
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await clearMongoCollections();
});
afterAll(stopMongoMemory);

const BODY = { age: 30, sex: 'male', heightCm: 172, weightKg: 70 };
const FOOD = { dietType: 'veg', allergens: ['milk'], dislikes: ['karela'], foodStyle: 'home', region: 'pan_indian' };
let phone = 0;

async function newUser(extra: Record<string, unknown> = {}) {
  const user = await UserModel.create({ phone: `+91661${String(++phone).padStart(7, '0')}`, role: 'user', tokenVersion: 0 });
  const answers = { ...BODY, activityLevel: 'light', workoutDaysPerWeek: 2, mainGoal: 'eat_healthy', ...extra } as Json;
  const { floorApplied, ...targets } = calculateTargets({
    sex: answers.sex, weightKg: answers.weightKg, heightCm: answers.heightCm, age: answers.age,
    activity: answers.activityLevel, mainGoal: answers.mainGoal, addOns: [], indianAdjustment: false,
  });
  void floorApplied;
  await ProfileModel.create({
    userId: user._id, addOns: [], ...FOOD, weeklyBudgetInr: 3000, householdSize: 1, treatMealsPerWeek: 0,
    healthEligible: true, dataProcessingConsent: true, aboutYouComplete: true, targets, ...answers,
  });
  const id = user._id.toString();
  const token = signAccessToken(id, 'user', JWT_SECRET);
  const call = (method: 'get' | 'put' | 'post', path: string, body?: object) => {
    const r = request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`);
    return body ? r.send(body) : r;
  };
  return { id, call, calories: targets.calories, saved: async () => (await ProfileModel.findOne({ userId: id }).lean()) as Json };
}
const expectError = (response: { status: number; body: Json }, status: number, code: string) =>
  expect([response.status, response.body.error?.code], JSON.stringify(response.body)).toEqual([status, code]);
const food = (name: string, extra: object = {}) =>
  FoodModel.create({ name, category: 'vegetable', per100g: { kcal: 20, protein: 1, carbs: 3, fat: 0, fibre: 1 }, dietType: 'vegan', ...extra });

describe('PUT /profile/body from Profile', () => {
  it('saves name, age and height, and answers with the old and new calories', async () => {
    const user = await newUser();
    const { status, body } = await user.call('put', '/profile/body', { ...BODY, name: ' Asha ', age: 50, heightCm: 160 });
    expect(status).toBe(200);
    expect(body).toMatchObject({ name: 'Asha', age: 50, heightCm: 160, calorieChange: { before: user.calories } });
    expect(body.calorieChange.after).toBeLessThan(user.calories);
    expect(body.calorieChange.after).toBe(body.targets.calories);
    expect((await user.call('get', '/profile')).body.name).toBe('Asha');
  });

  it('keeps the name when it is not sent, and removes it when it is empty', async () => {
    const user = await newUser({ name: 'Asha' });
    expect((await user.call('put', '/profile/body', BODY)).body.name).toBe('Asha');
    expect((await user.call('put', '/profile/body', { ...BODY, name: '' })).body.name).toBeUndefined();
    expect((await user.saved()).name).toBeUndefined();
  });

  it('still refuses anyone under 18 and changes nothing', async () => {
    const user = await newUser();
    expectError(await user.call('put', '/profile/body', { ...BODY, age: 17 }), 400, 'INVALID_BODY');
    expect((await user.saved()).age).toBe(30);
  });

  it('a new gender asks the health check again before any new plan', async () => {
    const user = await newUser();
    await user.call('put', '/profile/body', { ...BODY, sex: 'female' });
    expectError(await user.call('post', '/plans'), 400, 'HEALTH_CHECK_REQUIRED');
  });

  it('a new weight goes into the weight log, the same weight does not', async () => {
    const user = await newUser();
    await user.call('put', '/profile/body', BODY);
    expect((await user.saved()).weightsHistory).toEqual([]);
    await user.call('put', '/profile/body', { ...BODY, weightKg: 72 });
    expect((await user.call('get', '/profile/weights')).body.weights).toEqual([{ date: '2026-12-07', weightKg: 72 }]);
  });
});

describe('PUT /profile/food-habits from Profile', () => {
  it('saves diet, allergies and foods to avoid together', async () => {
    const [user, karela] = await Promise.all([newUser(), food('Bitter gourd')]);
    const { body } = await user.call('put', '/profile/food-habits', { ...FOOD, dietType: 'jain', allergens: ['milk', 'soy'], avoidFoodIds: [karela.id] });
    expect(body).toMatchObject({ dietType: 'jain', allergens: ['milk', 'soy'], avoidFoodIds: [karela.id], dislikes: ['karela'] });
  });

  it('without avoidFoodIds (About you) the list stays', async () => {
    const karela = await food('Bitter gourd');
    const user = await newUser({ avoidFoodIds: [karela._id] });
    await user.call('put', '/profile/food-habits', FOOD);
    expect((await user.saved()).avoidFoodIds.map(String)).toEqual([karela.id]);
  });

  it('an unknown food saves nothing at all, also not the diet', async () => {
    const user = await newUser();
    expectError(await user.call('put', '/profile/food-habits', { ...FOOD, dietType: 'vegan', avoidFoodIds: ['507f1f77bcf86cd799439011'] }), 400, 'UNKNOWN_FOOD');
    expect((await user.saved()).dietType).toBe('veg');
  });
});

describe('activity and goal', () => {
  it('answer with the old and new calories', async () => {
    const user = await newUser();
    const active = (await user.call('put', '/profile/activity', { activityLevel: 'active', workoutDaysPerWeek: 4 })).body;
    expect(active.calorieChange.before).toBe(user.calories);
    expect(active.calorieChange.after).toBeGreaterThan(user.calories);
    const gain = (await user.call('put', '/profile/goals', { mainGoal: 'gain', addOns: [] })).body;
    expect(gain.calorieChange.before).toBe(active.calorieChange.after);
    expect(gain.calorieChange.after).toBeGreaterThan(gain.calorieChange.before);
  });
});

describe('weight log', () => {
  it("saves today's weight in the log and the profile, and calculates the calories again", async () => {
    const user = await newUser();
    const { status, body } = await user.call('post', '/profile/weights', { weightKg: 80.04 });
    expect(status).toBe(200);
    expect(body).toMatchObject({ weightKg: 80, weights: [{ date: '2026-12-07', weightKg: 80 }], calorieChange: { before: user.calories } });
    expect(body.calorieChange.after).toBeGreaterThan(user.calories);
    expect((await user.call('get', '/profile/targets')).body.targets.calories).toBe(body.calorieChange.after);
  });

  it('a small change also changes the calories', async () => {
    const user = await newUser();
    const { calorieChange } = (await user.call('post', '/profile/weights', { weightKg: 71 })).body;
    expect(calorieChange.after).not.toBe(calorieChange.before);
    expect(Math.abs(calorieChange.after - calorieChange.before)).toBeLessThan(50);
  });

  it('has one entry for each day in India, oldest first', async () => {
    const user = await newUser();
    await user.call('post', '/profile/weights', { weightKg: 70 });
    clock = new Date('2026-12-07T18:29:00Z'); // 23:59 in India: the same day
    await user.call('post', '/profile/weights', { weightKg: 70.5 });
    clock = new Date('2026-12-07T18:30:00Z'); // 00:00 in India: the next day
    await user.call('post', '/profile/weights', { weightKg: 69.8 });
    expect((await user.call('get', '/profile/weights')).body.weights).toEqual([
      { date: '2026-12-07', weightKg: 70.5 },
      { date: '2026-12-08', weightKg: 69.8 },
    ]);
  });

  it('two saves at the same moment give one entry', async () => {
    const user = await newUser();
    await Promise.all([71, 72, 73].map((weightKg) => user.call('post', '/profile/weights', { weightKg })));
    expect((await user.saved()).weightsHistory).toHaveLength(1);
  });

  it.each([{}, { weightKg: 19 }, { weightKg: 301 }, { weightKg: '70' }, { weightKg: 70, date: '2020-01-01' }])('refuses %j', async (body) => {
    const user = await newUser();
    expectError(await user.call('post', '/profile/weights', body), 400, 'INVALID_BODY');
    expect((await user.saved()).weightKg).toBe(70);
  });

  it('needs a login and a finished profile, and an out-of-scope user gets the doctor message', async () => {
    expect((await request(app).post('/api/v1/profile/weights').send({ weightKg: 70 })).status).toBe(401);
    expect((await request(app).get('/api/v1/profile/weights')).status).toBe(401);
    const user = await newUser({ healthEligible: false });
    expectError(await user.call('post', '/profile/weights', { weightKg: 70 }), 403, 'NOT_ELIGIBLE');
    await ProfileModel.deleteMany({});
    expectError(await user.call('post', '/profile/weights', { weightKg: 70 }), 404, 'NOT_FOUND');
    expect(await ProfileModel.countDocuments()).toBe(0);
  });

  it('can be sent again after the server failed halfway', async () => {
    const user = await newUser();
    const real = ProfileModel.findOneAndUpdate.bind(ProfileModel);
    let calls = 0;
    // The weight is saved, then the step that saves the new calories fails.
    vi.spyOn(ProfileModel, 'findOneAndUpdate').mockImplementation(((...args: Parameters<typeof real>) => {
      if (++calls === 2) throw new Error('database gone');
      return real(...args);
    }) as never);
    expect((await user.call('post', '/profile/weights', { weightKg: 80 })).status).toBe(500);
    const again = await user.call('post', '/profile/weights', { weightKg: 80 });
    expect(again.status).toBe(200);
    expect(again.body.weights).toEqual([{ date: '2026-12-07', weightKg: 80 }]);
    expect(again.body.calorieChange.before).toBe(user.calories);
    expect(again.body.calorieChange.after).toBeGreaterThan(user.calories);
  });

  it('starts with the weight from About you', async () => {
    const user = await newUser({ aboutYouComplete: false });
    await user.call('put', '/profile/consents', { dataProcessing: true });
    expect((await user.call('get', '/profile/weights')).body.weights).toEqual([{ date: '2026-12-07', weightKg: 70 }]);
  });
});

// 172 cm: BMI 18.5 is 54.7 kg.
describe('a low weight with the goal "lose weight"', () => {
  it.each([
    ['weight log', 'post', '/profile/weights', { weightKg: 54 }],
    ['new weight in Profile', 'put', '/profile/body', { ...BODY, weightKg: 54 }],
    ['new height in Profile', 'put', '/profile/body', { ...BODY, weightKg: 60, heightCm: 185 }],
  ] as const)('%s: pauses new plans and never changes the goal', async (_name, method, path, body) => {
    const user = await newUser({ mainGoal: 'lose', weightKg: 60 });
    expect((await user.call('get', '/profile')).body.weightLossPaused).toBe(false);
    const saved = await user.call(method, path, body);
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ mainGoal: 'lose', weightLossPaused: true });
    expectError(await user.call('post', '/plans'), 409, 'WEIGHT_LOSS_PAUSED');
    expect((await user.saved()).mainGoal).toBe('lose');
  });

  it('"Eat healthy" ends the pause, and so does a higher weight', async () => {
    const user = await newUser({ mainGoal: 'lose', weightKg: 54 });
    expect((await user.call('put', '/profile/goals', { mainGoal: 'eat_healthy', addOns: [] })).body).toMatchObject({ mainGoal: 'eat_healthy', weightLossPaused: false });
    const other = await newUser({ mainGoal: 'lose', weightKg: 54 });
    expect((await other.call('post', '/profile/weights', { weightKg: 56 })).body.weightLossPaused).toBe(false);
  });

  it('nobody with a low weight can start with "lose weight"', async () => {
    const user = await newUser({ weightKg: 54 });
    expectError(await user.call('put', '/profile/goals', { mainGoal: 'lose', addOns: [] }), 409, 'GOAL_NOT_SAFE');
    expect((await user.saved()).mainGoal).toBe('eat_healthy');
    expect((await user.call('put', '/profile/goals', { mainGoal: 'gain', addOns: [] })).status).toBe(200);
  });
});

describe('GET /foods', () => {
  it('finds foods by the start of a word in any name, and sends names only', async () => {
    await Promise.all([food('Spinach', { displayName: 'Palak (Spinach)', localNames: ['पालक'] }), food('Paneer'), food('Onion', { localNames: ['Pyaz'] })]);
    const user = await newUser();
    const names = async (search: string) => (await user.call('get', `/foods?search=${encodeURIComponent(search)}`)).body.foods.map((f: Json) => f.name);
    expect(await names('pa')).toEqual(['Paneer', 'Palak (Spinach)']);
    expect(await names('spin')).toEqual(['Palak (Spinach)']);
    expect(await names('PYAZ')).toEqual(['Onion']);
    expect(await names('पाल')).toEqual(['Palak (Spinach)']);
    expect(await names('ion')).toEqual([]);
    expect(await names('.*')).toEqual([]);
    expect(Object.keys((await user.call('get', '/foods?search=onion')).body.foods[0])).toEqual(['id', 'name']);
  });

  it('gives the names of saved foods, and at most 20 results', async () => {
    const made = await Promise.all(Array.from({ length: 25 }, (_, i) => food(`Gourd ${String(i).padStart(2, '0')}`)));
    const user = await newUser();
    expect((await user.call('get', '/foods?search=gourd')).body.foods).toHaveLength(20);
    expect((await user.call('get', `/foods?ids=${made[3]!.id},${made[1]!.id}`)).body.foods.map((f: Json) => f.name)).toEqual(['Gourd 01', 'Gourd 03']);
  });

  it('needs a login and a good query', async () => {
    expect((await request(app).get('/api/v1/foods?search=onion')).status).toBe(401);
    const user = await newUser();
    for (const query of ['', '?search=a', '?ids=x', '?search[$ne]=x']) expectError(await user.call('get', `/foods${query}`), 400, 'INVALID_BODY');
  });
});

describe('privacy', () => {
  it("never reads or changes another user's data", async () => {
    const [user, other] = [await newUser(), await newUser({ name: 'Other', weightsHistory: [{ date: clock, weightKg: 91.7 }] })];
    const before = await other.saved();
    await user.call('put', '/profile/body', { ...BODY, name: 'Me', weightKg: 77, userId: other.id });
    await user.call('put', '/profile/food-habits', { ...FOOD, dietType: 'vegan', userId: other.id });
    await user.call('put', '/profile/goals', { mainGoal: 'gain', addOns: [], userId: other.id });
    await user.call('post', '/profile/weights', { weightKg: 78 });
    expect(await other.saved()).toEqual(before);
    expect(JSON.stringify((await user.call('get', '/profile/weights')).body)).not.toContain('91.7');
  });

  it('no name, weight, allergy or food search reaches the log', async () => {
    const user = await newUser();
    await user.call('put', '/profile/body', { ...BODY, name: 'Secretname', weightKg: 83.7 });
    await user.call('put', '/profile/food-habits', { ...FOOD, allergens: ['shellfish'] });
    await user.call('post', '/profile/weights', { weightKg: 84.3 });
    await user.call('post', '/profile/weights', { weightKg: 999.9 });
    await user.call('get', '/foods?search=peanut');
    const log = logLines.join('\n');
    expect(logLines.length).toBeGreaterThanOrEqual(5);
    for (const secret of ['Secretname', '83.7', '84.3', '999.9', 'shellfish', 'peanut']) expect(log).not.toContain(secret);
  });
});
