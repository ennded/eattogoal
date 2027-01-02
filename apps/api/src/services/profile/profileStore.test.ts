import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Types } from 'mongoose';
import pino from 'pino';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app.js';
import { ProfileModel, type IProfile } from '../../models/Profile.js';
import { UserModel } from '../../models/User.js';
import { signAccessToken } from '../../routes/auth/jwtUtils.js';
import { clearMongoCollections, startMongoMemory, stopMongoMemory } from '../../test/mongoMemory.js';
import { keyFingerprint, open, seal, setHealthKeys } from '../healthVault.js';
import { MAX_TRIES, SEALED_FIELDS, readProfile, updateProfile } from './profileStore.js';

// What is in the database, and what happens when it is not as it should be. Made-up people only.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const JWT_SECRET = 'test-jwt-secret-32-chars-long!!!!!';
const KEY = 'a'.repeat(64);
const OTHER_KEY = 'b'.repeat(64);
const TARGETS = { calcVersion: '1.0.0', calories: 1800, protein: 70, fat: 50, carbs: 268, bmr: 1300, tdee: 1800 };
const ANSWERS = {
  name: 'Zorawar', age: 37, sex: 'female', heightCm: 161, weightKg: 63.5, weightsHistory: [{ date: new Date('2026-12-01T06:00:00Z'), weightKg: 63.5 }],
  targetWeightKg: 58, targetDate: new Date('2027-03-01T00:00:00Z'), mainGoal: 'eat_healthy', addOns: ['home_style'], activityLevel: 'light', workoutDaysPerWeek: 2,
  targets: TARGETS, dietType: 'veg', allergens: ['peanut', 'milk'], dislikes: ['karela'], avoidFoodIds: [new Types.ObjectId()], wantFoodIds: [new Types.ObjectId()], healthEligible: true,
};
const PLAIN = { foodStyle: 'home', region: 'pan_indian', weeklyBudgetInr: 3000, householdSize: 2, treatMealsPerWeek: 1, aboutYouComplete: true, dataProcessingConsent: true, pinnedMeals: [] };

let app: ReturnType<typeof createApp>;
let logLines: string[];
beforeAll(async () => {
  await startMongoMemory();
  await ProfileModel.init();
}, 60_000);
beforeEach(() => {
  logLines = [];
  app = createApp({
    webOrigin: 'http://localhost:5173', logger: pino({ level: 'info' }, { write: (line: string) => void logLines.push(line) }), isProduction: false, jwtSecret: JWT_SECRET,
    jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!', otpSecret: 'test-otp-secret-16c', healthEncryptionKey: KEY, now: () => new Date('2026-12-07T06:00:00Z'),
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await clearMongoCollections();
});
afterAll(stopMongoMemory);

let phone = 0;
async function newUser(rows: 'old' | 'encrypted' | 'none' = 'encrypted') {
  const user = await UserModel.create({ phone: `+91662${String(++phone).padStart(7, '0')}`, role: 'user', tokenVersion: 0 });
  const id = user._id.toString();
  if (rows === 'old') await ProfileModel.create({ userId: user._id, ...PLAIN, ...ANSWERS } as never);
  if (rows === 'encrypted') await updateProfile(id, (p) => void Object.assign(p, structuredPlain()), { create: true });
  const token = signAccessToken(id, 'user', JWT_SECRET);
  const call = (method: 'get' | 'put' | 'post', url: string, body?: object) => {
    const r = request(app)[method](`/api/v1${url}`).set('Authorization', `Bearer ${token}`);
    return body ? r.send(body) : r;
  };
  return { id, call };
}
const structuredPlain = () => ({ ...PLAIN, ...ANSWERS }) as unknown as IProfile;
const raw = async (userId: string): Promise<Json> => ProfileModel.collection.findOne({ userId: new Types.ObjectId(userId) });
const setRaw = (userId: string, update: object) => ProfileModel.collection.updateOne({ userId: new Types.ObjectId(userId) }, update);

const expectUnreadable = (response: { status: number; body: Json }) => {
  expect([response.status, response.body.error?.code], JSON.stringify(response.body)).toEqual([500, 'PROFILE_UNREADABLE']);
  expect(response.body.error.message).toMatch(/can't open your saved answers.*Nothing was changed.*try again/i);
};

/** Only texts like "v1:iv:tag:ciphertext", and no plain answer next to them. */
async function expectNothingReadable(userId: string) {
  const row = await raw(userId);
  expect(Object.keys(row).filter((key) => (SEALED_FIELDS as string[]).includes(key))).toEqual([]);
  expect(Object.keys(row.sealed).sort()).toEqual([...SEALED_FIELDS].sort());
  for (const text of Object.values(row.sealed)) expect(text).toMatch(/^v1:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/);
  expect(JSON.stringify(row)).not.toMatch(/Zorawar|female|karela|peanut|milk|veg|light|eat_healthy|home_style|calories|2026-12-01|2027-03-01/);
}

describe('the row in the database', () => {
  it('shows none of the answers, and the API gives all of them back', async () => {
    const user = await newUser();
    await expectNothingReadable(user.id);
    expect(await readProfile(user.id)).toMatchObject({ ...PLAIN, ...ANSWERS, avoidFoodIds: [expect.anything()], wantFoodIds: [expect.anything()] });
    // "Foods I want" can show an allergy or a diet, so the food is nowhere in the row.
    expect(JSON.stringify(await raw(user.id))).not.toContain(String(ANSWERS.wantFoodIds[0]));
    const { body } = await user.call('get', '/profile');
    expect(body).toMatchObject({ name: 'Zorawar', weightKg: 63.5, allergens: ['peanut', 'milk'], targetDate: '2027-03-01T00:00:00.000Z', avoidFoodIds: ANSWERS.avoidFoodIds.map(String), wantFoodIds: ANSWERS.wantFoodIds.map(String), targets: TARGETS });
  });

  it('is encrypted from the first answer, and every step of About you keeps it so', async () => {
    const user = await newUser('none');
    const steps: [string, string, object][] = [
      ['put', '/profile/goals', { mainGoal: 'eat_healthy', addOns: ['home_style'] }],
      ['put', '/profile/body', { age: 37, sex: 'female', heightCm: 161, weightKg: 63.5, name: 'Zorawar' }],
      ['put', '/profile/activity', { activityLevel: 'light', workoutDaysPerWeek: 2 }],
      ['put', '/profile/food-habits', { dietType: 'veg', allergens: ['peanut'], dislikes: ['karela'], foodStyle: 'home', region: 'south_indian' }],
      ['put', '/profile/budget', { weeklyBudgetInr: 3000, householdSize: 1, treatMealsPerWeek: 0 }],
      ['post', '/profile/health-check', { anyApply: false }],
      ['put', '/profile/consents', { dataProcessing: true }],
    ];
    for (const [method, url, body] of steps) {
      expect((await user.call(method as 'put', url, body)).status, url).toBe(200);
      await expectNothingReadable(user.id);
    }
    expect((await user.call('post', '/profile/weights', { weightKg: 64 })).body).toMatchObject({ weightKg: 64, weights: [{ date: '2026-12-07', weightKg: 64 }] });
    await expectNothingReadable(user.id);
    expect((await user.call('get', '/profile')).body).toMatchObject({ aboutYouComplete: true, healthEligible: true, allergens: ['peanut'], name: 'Zorawar' });
  });

  it('the length does not show an answer', async () => {
    const lengths = async (change: (p: IProfile) => void) => {
      const user = await newUser();
      await updateProfile(user.id, change);
      return Object.values((await raw(user.id)).sealed as Record<string, string>).map((text) => text.length);
    };
    const passed = await lengths(() => undefined);
    expect(await lengths((p) => void Object.assign(p, { healthEligible: false, mainGoal: 'lose', dietType: 'eggetarian', allergens: [], dislikes: [], name: undefined, age: undefined }))).toEqual(passed);
  });
});

describe('an old row that was never encrypted', () => {
  it('can be read, and the first save encrypts all of it', async () => {
    const user = await newUser('old');
    const before = (await user.call('get', '/profile')).body;
    expect(before).toMatchObject({ weightKg: 63.5, allergens: ['peanut', 'milk'] });
    expect((await raw(user.id)).weightKg).toBe(63.5);
    expect((await user.call('put', '/profile/region', { region: 'south_indian' })).status).toBe(200);
    await expectNothingReadable(user.id);
    expect((await user.call('get', '/profile')).body).toEqual({ ...before, region: 'south_indian' });
  });
});

describe('a row that was encrypted before "Foods I want" existed', () => {
  it('can be read, and the next save adds the new field', async () => {
    const user = await newUser();
    const before = (await user.call('get', '/profile')).body;
    await setRaw(user.id, { $unset: { 'sealed.wantFoodIds': 1 } });
    const { status, body } = await user.call('get', '/profile');
    expect([status, body]).toEqual([200, { ...before, wantFoodIds: [] }]);
    expect((await user.call('put', '/profile/region', { region: 'south_indian' })).status).toBe(200);
    await expectNothingReadable(user.id);
  });
});

describe('a value that cannot be trusted is a clear error, never an empty answer', () => {
  /** Every way to read or change a profile. */
  async function expectAllRefused(user: Awaited<ReturnType<typeof newUser>>) {
    const before = JSON.stringify(await raw(user.id));
    expectUnreadable(await user.call('get', '/profile'));
    expectUnreadable(await user.call('get', '/profile/targets'));
    expectUnreadable(await user.call('get', '/profile/weights'));
    expectUnreadable(await user.call('post', '/profile/weights', { weightKg: 70 }));
    expectUnreadable(await user.call('put', '/profile/region', { region: 'south_indian' }));
    expectUnreadable(await user.call('post', '/profile/health-check', { anyApply: false }));
    expectUnreadable(await user.call('post', '/plans'));
    expect(JSON.stringify(await raw(user.id))).toBe(before);
    expect(logLines.join('')).not.toMatch(/Zorawar|peanut|63\.5|karela/);
  }

  it('the wrong key', async () => {
    const user = await newUser();
    setHealthKeys({ 1: OTHER_KEY });
    await expectAllRefused(user);
    expectUnreadable(await user.call('get', '/plans/current'));
  });

  it.each<[string, (row: Json) => object]>([
    ['one changed letter', (row) => ({ $set: { 'sealed.allergens': row.sealed.allergens.replace(/.$/, (c: string) => (c === '0' ? '1' : '0')) } })],
    ['a missing value', () => ({ $unset: { 'sealed.allergens': 1 } })],
    ['an empty value', () => ({ $set: { 'sealed.allergens': '' } })],
    ['the value of another field', (row) => ({ $set: { 'sealed.allergens': row.sealed.dislikes } })],
    ['a short tag', (row) => ({ $set: { 'sealed.allergens': row.sealed.allergens.replace(/:([0-9a-f]{8})[0-9a-f]{24}:/, ':$1:') } })],
    ['an unknown key version', (row) => ({ $set: { 'sealed.allergens': row.sealed.allergens.replace('v1:', 'v2:') } })],
    ['no encrypted values at all', () => ({ $unset: { sealed: 1 } })],
    ['no revision', () => ({ $unset: { rev: 1 } })],
    ['a plain answer on an encrypted row', () => ({ $set: { allergens: [] } })],
    ['a plain health check on an encrypted row', () => ({ $set: { healthEligible: true } })],
    ['only plain answers on a row that was encrypted', () => ({ $unset: { sealed: 1 }, $set: { allergens: [], mainGoal: 'gain' } })],
  ])('%s', async (_name, damage) => {
    const user = await newUser();
    await setRaw(user.id, damage(await raw(user.id)));
    await expectAllRefused(user);
  });

  it('a value, or all values, copied from another user', async () => {
    const [me, other] = [await newUser(), await newUser()];
    const { sealed } = await raw(other.id);
    await setRaw(me.id, { $set: { 'sealed.allergens': sealed.allergens } });
    await expectAllRefused(me);
    await setRaw(me.id, { $set: { sealed } });
    await expectAllRefused(me);
    expect((await other.call('get', '/profile')).status).toBe(200);
  });
});

describe('saves at the same time', () => {
  it.each(['old', 'encrypted'] as const)('a weigh-in and edits of the profile: nothing is lost (%s row)', async (rows) => {
    const user = await newUser(rows);
    const answers = await Promise.all([
      user.call('post', '/profile/weights', { weightKg: 65 }),
      user.call('put', '/profile/activity', { activityLevel: 'active', workoutDaysPerWeek: 5 }),
      user.call('put', '/profile/food-habits', { dietType: 'vegan', allergens: ['gluten'], dislikes: [], foodStyle: 'home', region: 'south_indian' }),
      user.call('put', '/profile/budget', { weeklyBudgetInr: 4000, householdSize: 1, treatMealsPerWeek: 0 }),
    ]);
    expect(answers.map((a) => a.status)).toEqual([200, 200, 200, 200]);
    const saved = (await readProfile(user.id))!;
    expect(saved).toMatchObject({ weightKg: 65, activityLevel: 'active', dietType: 'vegan', allergens: ['gluten'], weeklyBudgetInr: 4000 });
    expect(saved.weightsHistory.map((w) => w.weightKg)).toEqual([63.5, 65]);
    // The targets belong to the last answers, whoever came last.
    expect((await user.call('put', '/profile/activity', { activityLevel: 'active', workoutDaysPerWeek: 5 })).body.calorieChange).toEqual({ before: saved.targets!.calories, after: saved.targets!.calories });
  });

  it('two first saves make one profile with both answers', async () => {
    const user = await newUser('none');
    await Promise.all([user.call('put', '/profile/goals', { mainGoal: 'gain', addOns: [] }), user.call('put', '/profile/activity', { activityLevel: 'light', workoutDaysPerWeek: 1 })]);
    expect(await ProfileModel.countDocuments({ userId: user.id })).toBe(1);
    expect(await readProfile(user.id)).toMatchObject({ mainGoal: 'gain', activityLevel: 'light' });
  });

  it('a save that always loses stops, says "Please try again", and saves nothing', async () => {
    const user = await newUser();
    const before = JSON.stringify(await raw(user.id));
    const lost = vi.spyOn(ProfileModel, 'updateOne').mockResolvedValue({ matchedCount: 0 } as never);
    const { status, body } = await user.call('post', '/profile/weights', { weightKg: 70 });
    expect([status, body.error.code]).toEqual([409, 'PROFILE_BUSY']);
    expect(body.error.message).toMatch(/Nothing was saved\. Please try again\./);
    expect(lost).toHaveBeenCalledTimes(MAX_TRIES);
    expect(JSON.stringify(await raw(user.id))).toBe(before);
  });
});

describe('the key', () => {
  it('can change: old values open with the old version, new ones use the new version', async () => {
    const user = await newUser();
    setHealthKeys({ 1: KEY, 2: OTHER_KEY }, 2);
    expect(await readProfile(user.id)).toMatchObject({ name: 'Zorawar' });
    await updateProfile(user.id, (p) => void (p.age = 38));
    for (const text of Object.values((await raw(user.id)).sealed)) expect(text).toMatch(/^v2:/);
    setHealthKeys({ 2: OTHER_KEY }, 2);
    expect(await readProfile(user.id)).toMatchObject({ name: 'Zorawar', age: 38 });
  });

  it('the same value never looks the same twice', () => {
    expect(seal('x', 'a', 64)).not.toBe(seal('x', 'a', 64));
    expect(open(seal('x', 'a', 64), 'a')).toBe('x');
  });

  it('the fingerprint is short, the same for the same key, and no part of the key', () => {
    const key = randomBytes(32).toString('hex');
    expect(keyFingerprint(key)).toMatch(/^[0-9a-f]{8}$/);
    expect(keyFingerprint(key.toUpperCase())).toBe(keyFingerprint(key));
    expect(key).not.toContain(keyFingerprint(key));
    expect(keyFingerprint(OTHER_KEY)).not.toBe(keyFingerprint(key));
  });
});

it('no other code touches the profile rows, or encrypts health data', () => {
  const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const files = (readdirSync(src, { recursive: true }) as string[]).map((f) => f.replaceAll('\\', '/')).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
  const using = (word: RegExp) => files.filter((f) => word.test(readFileSync(path.join(src, f), 'utf8'))).sort();
  expect(using(/\bProfileModel\b/)).toEqual(['models/Profile.ts', 'services/account/userData.ts', 'services/profile/profileStore.ts']);
  expect(using(/\b(seal|open)\b[^;\n]*from '.*healthVault\.js'/)).toEqual(['services/planner/builtWith.ts', 'services/profile/profileStore.ts']);
});
