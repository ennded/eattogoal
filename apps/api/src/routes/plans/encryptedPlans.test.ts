import { readFile } from 'node:fs/promises';
import { Types } from 'mongoose';
import pino from 'pino';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { MealPlanModel } from '../../models/MealPlan.js';
import { ProfileModel } from '../../models/Profile.js';
import { UserModel } from '../../models/User.js';
import { importSampleData } from '../../seed.js';
import type { AccountDeletion } from '../../services/account/deleteAccount.js';
import { setHealthKeys } from '../../services/healthVault.js';
import { startMongoMemory, stopMongoMemory } from '../../test/mongoMemory.js';
import { signAccessToken } from '../auth/jwtUtils.js';

// One made-up user from the first answer to the deleted account, with everything encrypted on the way.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const JWT_SECRET = 'test-jwt-secret-32-characters-long!!';
const KEY = 'a'.repeat(64);

beforeAll(async () => {
  await startMongoMemory();
  const read = async (name: string) => JSON.parse(await readFile(new URL(`../../../data/${name}.json`, import.meta.url), 'utf-8')) as unknown[];
  await importSampleData(
    { foods: await read('foods'), portionMeasures: await read('portionMeasures'), groceryItems: await read('groceryItems'), recipes: await read('recipes') },
    { approveRecipes: true },
  );
}, 300_000);
afterAll(stopMongoMemory);

it('About you, plan, swap, weight, new plan and delete account work on encrypted rows', async () => {
  let clock = new Date('2026-06-15T02:00:00Z');
  const app = createApp({
    webOrigin: 'http://localhost:5173', logger: pino({ level: 'silent' }), isProduction: false, jwtSecret: JWT_SECRET,
    jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!', otpSecret: 'test-otp-secret-16c', healthEncryptionKey: KEY, now: () => clock,
  });
  const user = await UserModel.create({ phone: '+916630000001', role: 'user', tokenVersion: 0 });
  const id = user._id.toString();
  const token = signAccessToken(id, 'user', JWT_SECRET);
  const send = (method: 'get' | 'put' | 'post', url: string, body?: object) => request(app)[method](`/api/v1${url}`).set('Authorization', `Bearer ${token}`).send(body);
  const ok = async (method: 'get' | 'put' | 'post', url: string, body?: object): Promise<Json> => {
    const response = await send(method, url, body);
    expect(response.status, `${url} ${JSON.stringify(response.body)}`).toBeLessThan(300);
    return response.body;
  };
  await ok('put', '/profile/goals', { mainGoal: 'eat_healthy', addOns: [] });
  await ok('put', '/profile/body', { age: 30, sex: 'female', heightCm: 160, weightKg: 60 });
  await ok('put', '/profile/activity', { activityLevel: 'light', workoutDaysPerWeek: 2 });
  await ok('put', '/profile/food-habits', { dietType: 'veg', allergens: ['peanut'], dislikes: [], foodStyle: 'home', region: 'north_indian' });
  await ok('put', '/profile/budget', { weeklyBudgetInr: 3000, householdSize: 1, treatMealsPerWeek: 0 });
  await ok('post', '/profile/health-check', { anyApply: false });
  const { targets } = await ok('put', '/profile/consents', { dataProcessing: true });

  const plan = await ok('post', '/plans');
  const { calories, protein, fat, carbs } = targets;
  expect(plan.builtWith).toEqual({ calories, protein, fat, carbs, weeklyBudgetInr: 3000 });
  const row = (await MealPlanModel.collection.findOne({ _id: new Types.ObjectId(plan.id as string) }))!;
  expect(Object.keys(row.builtWith).sort()).toEqual(['sealed', 'weeklyBudgetInr']);

  const swapped = await ok('post', `/plans/${plan.id}/swap`, { date: plan.days[2].date, slot: 'dinner' });
  expect(swapped.builtWith).toEqual(plan.builtWith);
  await ok('post', `/plans/${plan.id}/approve`);
  expect((await ok('get', '/plans/current')).builtWith).toEqual(plan.builtWith);

  // A new allergy is seen at once in the approved plan.
  await ok('put', '/profile/food-habits', { dietType: 'veg', allergens: ['milk'], dislikes: [], foodStyle: 'home', region: 'north_indian' });
  expect(JSON.stringify(await ok('get', '/plans/current'))).toContain('"allergyAlert":["milk"]');
  await ok('put', '/profile/food-habits', { dietType: 'veg', allergens: [], dislikes: [], foodStyle: 'home', region: 'north_indian' });

  clock = new Date('2026-06-17T02:00:00Z');
  const { calorieChange } = await ok('post', '/profile/weights', { weightKg: 66 });
  const next = await ok('post', '/plans', { replaceApproved: true });
  expect(next.builtWith.calories).toBe(calorieChange.after);
  await ok('post', `/plans/${next.id}/approve`);
  // Today comes from the plan before: its own targets are opened for it.
  expect((await ok('get', '/plans/current')).today.date).toBe('2026-06-17');

  // With a wrong key there is a clear error, not a plan without its numbers or alerts.
  setHealthKeys({ 1: 'b'.repeat(64) });
  for (const url of ['/plans/current', `/plans/${next.id}/grocery-list`]) {
    const { status, body } = await send('get', url);
    expect([status, body.error.code]).toEqual([500, 'PROFILE_UNREADABLE']);
  }
  // Deleting works also then.
  expect((await (app.locals.accountDeletion as AccountDeletion).start(id)).status).toBe('deleted');
  expect([await ProfileModel.countDocuments(), await MealPlanModel.countDocuments()]).toEqual([0, 0]);
}, 120_000);
