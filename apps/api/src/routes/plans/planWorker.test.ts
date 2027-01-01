import { Worker } from 'node:worker_threads';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { WEEK_SEEDS, calculateTargets, makeWeek, type MakeWeekInput, type MakeWeekResult } from '@eat2goal/shared';
import { createApp } from '../../app.js';
import { RATE_LIMIT_MAX_REQUESTS } from '../../config/constants.js';
import { FoodModel } from '../../models/Food.js';
import { MealPlanModel } from '../../models/MealPlan.js';
import { PantryModel } from '../../models/Pantry.js';
import { ProfileModel } from '../../models/Profile.js';
import { UserModel } from '../../models/User.js';
import { readAllRecipes, readDataFile } from '../../scripts/checkRecipes.js';
import { importSampleData } from '../../seed.js';
import type { AccountDeletion } from '../../services/account/deleteAccount.js';
import { MockGoalParser } from '../../services/goal/GoalParser.js';
import { PlanRunner, startPlanWorker } from '../../services/planner/planRunner.js';
import { ConsoleSmsProvider } from '../../services/sms/SmsProvider.js';
import { startMongoMemory, stopMongoMemory } from '../../test/mongoMemory.js';
import { signAccessToken } from '../auth/jwtUtils.js';

// Plans are made in a worker thread: the same weeks as without it, and the server stays quick. All recipes, made-up users only.

const JWT_SECRET = 'test-jwt-secret-32-characters-long!!';
const now = new Date('2026-06-15T06:00:00Z');
const silent = pino({ level: 'silent' });
/** What "a simple request" may take while a plan is made. */
const QUICK_MS = 300;
/** Each round is one request without a login and one with it. */
const ROUNDS_PER_APP = RATE_LIMIT_MAX_REQUESTS / 2;

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
let phone = 0;
const runners: PlanRunner[] = [];

/** The slowest weeks come from this user: lose weight, Rs 1,000 a week, nothing at home. */
const body = { sex: 'female', age: 35, heightCm: 160, weightKg: 65 } as const;
const HARD = {
  mainGoal: 'lose', weeklyBudgetInr: 1000, ...body,
  targets: calculateTargets({ ...body, activity: 'light', mainGoal: 'lose', addOns: [], indianAdjustment: false }),
};
/** Random numbers that gave one of the slowest weeks: 5.6 seconds, and 1.3 seconds without a pause before the worker. */
const HARD_SEEDS = Array.from({ length: WEEK_SEEDS }, (_, i) => 1001 + 7919 * (i + 1));

beforeAll(async () => {
  await startMongoMemory();
  await importSampleData(
    { foods: await readDataFile('foods'), portionMeasures: await readDataFile('portionMeasures'), groceryItems: await readDataFile('groceryItems'), recipes: await readAllRecipes() },
    { approveRecipes: true },
  );
  await MealPlanModel.init();
}, 300_000);
afterAll(stopMongoMemory);
afterEach(async () => {
  await Promise.all(runners.splice(0).map((runner) => runner.close()));
  await Promise.all([UserModel, ProfileModel, PantryModel, MealPlanModel].map((m) => (m as typeof UserModel).deleteMany({})));
});

/** A worker that only runs this code for each plan. */
const fakeWorker = (code: string, workerData?: unknown) =>
  new Worker(`const { parentPort, workerData } = require('node:worker_threads'); parentPort.on('message', () => { ${code} });`, { eval: true, workerData });
const answering = (result: MakeWeekResult) => fakeWorker('parentPort.postMessage({ result: workerData })', result);
const endless = () => fakeWorker('for (;;);');
const crashing = () => fakeWorker("throw new Error('gluten in Secret Dish')");
/** Keeps its thread busy for 2 seconds, then finds no week. */
const slow = () => fakeWorker("const end = Date.now() + 2000; while (Date.now() < end); parentPort.postMessage({ result: { ok: false, reason: 'no_recipes' } })");

function newRunner(options: Partial<ConstructorParameters<typeof PlanRunner>[0]> = {}) {
  const runner = new PlanRunner({ logger: silent, ...options });
  runners.push(runner);
  return runner;
}
/** The workers in this order. The last one is used again. */
const inOrder = (...starts: (() => Worker)[]) => () => (starts.length > 1 ? starts.shift()! : starts[0]!)();

const newApp = (planner: PlanRunner, logger = silent) =>
  createApp({
    webOrigin: 'http://localhost:5173', logger, isProduction: false, jwtSecret: JWT_SECRET, jwtRefreshSecret: 'test-refresh-secret-32-chars-long!!',
    otpSecret: 'test-otp-secret-16c', smsProvider: new ConsoleSmsProvider(), goalParser: new MockGoalParser(), healthEncryptionKey: 'a'.repeat(64), now: () => now, planner,
  });

async function newUser(app: ReturnType<typeof createApp>, extra: Record<string, unknown> = {}) {
  const user = await UserModel.create({ phone: `+91880${String(++phone).padStart(7, '0')}`, role: 'user', tokenVersion: 0 });
  await ProfileModel.create({
    userId: user._id, mainGoal: 'eat_healthy', addOns: [], age: 30, sex: 'female', heightCm: 160, weightKg: 60, activityLevel: 'light', workoutDaysPerWeek: 2, dietType: 'veg',
    allergens: [], dislikes: [], foodStyle: 'home', region: 'north_indian', weeklyBudgetInr: 1500, householdSize: 1, treatMealsPerWeek: 0, healthEligible: true, dataProcessingConsent: true,
    aboutYouComplete: true, targets: { calcVersion: '1.0.0', calories: 1800, protein: 70, fat: 50, carbs: 268, bmr: 1300, tdee: 1800 }, ...extra,
  });
  const auth = `Bearer ${signAccessToken(user._id.toString(), 'user', JWT_SECRET)}`;
  return {
    id: user._id.toString(),
    plan: async (send: object = {}) => {
      const { status, body: answer } = await request(app).post('/api/v1/plans').set('Authorization', auth).send(send);
      return { status, body: answer as Json, code: (answer as Json).error?.code as string | undefined };
    },
    targets: async (on = app) => (await request(on).get('/api/v1/profile/targets').set('Authorization', auth)).status,
  };
}

/** What the API sends to the planner for this user, with fixed seeds, and a real week made from it. */
async function inputOf(extra: Record<string, unknown>, before?: object): Promise<MakeWeekInput> {
  const inputs: MakeWeekInput[] = [];
  const keep = { run: async (input: MakeWeekInput) => { inputs.push(input); return makeWeek({ ...input, seeds: HARD_SEEDS }); } } as unknown as PlanRunner;
  const user = await newUser(newApp(keep), extra);
  if (before) expect((await user.plan()).status).toBe(201);
  await user.plan(before ?? {});
  return { ...inputs.at(-1)!, seeds: HARD_SEEDS };
}

/** A planner that waits until the test lets it go on. */
function heldPlanner(result: MakeWeekResult) {
  let release = () => undefined as void;
  let started = () => undefined as void;
  const isRunning = new Promise<void>((resolve) => { started = resolve; });
  const run = vi.fn(() => {
    started();
    return new Promise<MakeWeekResult>((resolve) => { release = () => resolve(result); });
  });
  return { planner: { run, close: async () => undefined } as unknown as PlanRunner, run, isRunning, release: () => release() };
}

let easyWeek: MakeWeekResult | undefined;
/** A real week, worked out once. */
const aWeek = async () => (easyWeek ??= await makeWeek(await inputOf({})));

describe('the same week as without the worker', () => {
  it.each<[string, Record<string, unknown>, object?]>([
    ['the slowest case: lose weight, Rs 1,000, nothing at home', HARD],
    ['an easy week', {}],
    ['allergies', { allergens: ['gluten', 'milk'] }],
    ['two people, treats, disliked food', { householdSize: 2, weeklyBudgetInr: 2200, treatMealsPerWeek: 2, dislikes: ['Paneer'] }],
    ['a cheaper plan', {}, { cheaper: true }],
  ])('%s', async (_name, extra, before) => {
    const input = await inputOf(extra, before);
    const expected = await makeWeek(input);
    expect(expected.ok).toBe(true);
    expect(await newRunner().run(input)).toEqual(expected);
  }, 90_000);
});

describe('other requests while a plan is made', () => {
  /**
   * Asks again and again until the plan is ready. Answers with the slowest time.
   * A slow computer needs more requests than the rate limit allows, so a new app (same process, own counter) takes over in time.
   */
  async function slowestWhile(app: ReturnType<typeof createApp>, user: Awaited<ReturnType<typeof newUser>>, plan: Promise<unknown>) {
    let ready = false;
    void plan.finally(() => { ready = true; });
    let slowest = 0;
    let count = 0;
    let asked = app;
    for (let round = 1; !ready; round += 1) {
      if (round % ROUNDS_PER_APP === 0) asked = newApp(newRunner());
      for (const ask of [async () => (await request(asked).get('/api/v1/health')).status, () => user.targets(asked)]) {
        const from = performance.now();
        expect(await ask()).toBe(200);
        slowest = Math.max(slowest, performance.now() - from);
        count += 1;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return { slowest, count };
  }

  it('answers quickly next to a job that takes 2 seconds', async () => {
    const app = newApp(newRunner({ startWorker: slow }));
    const user = await newUser(app);
    const plan = user.plan();
    const { slowest, count } = await slowestWhile(app, user, plan);
    expect((await plan).code).toBe('NO_RECIPES');
    expect(count).toBeGreaterThan(20);
    expect(slowest).toBeLessThan(QUICK_MS);
  });

  it('answers quickly next to the slowest real case', async () => {
    const runner = newRunner();
    const run = runner.run.bind(runner);
    runner.run = (input) => run({ ...input, seeds: HARD_SEEDS });
    const app = newApp(runner);
    const user = await newUser(app, HARD);
    const plan = user.plan();
    const { slowest, count } = await slowestWhile(app, user, plan);
    expect((await plan).status).toBe(201);
    expect(count).toBeGreaterThan(20);
    expect(slowest).toBeLessThan(QUICK_MS);
  }, 90_000);
});

describe('one plan at a time for each user', () => {
  it('a double tap gets the same plan, and only one is made', async () => {
    const held = heldPlanner(await aWeek());
    const user = await newUser(newApp(held.planner));
    const first = user.plan();
    await held.isRunning;
    const second = user.plan();
    const other = await user.plan({ cheaper: true });
    expect([other.status, other.code]).toEqual([409, 'PLAN_RUNNING']);
    held.release();
    const [a, b] = await Promise.all([first, second]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(b.body.id).toBe(a.body.id);
    expect(held.run).toHaveBeenCalledTimes(1);
    expect(await MealPlanModel.countDocuments({ userId: user.id })).toBe(1);
  });

  it('a full line answers "busy", and there is room again later', async () => {
    const week = await aWeek();
    const runner = newRunner({ maxWaiting: 1, startWorker: () => fakeWorker('setTimeout(() => parentPort.postMessage({ result: workerData }), 1000)', week) });
    const run = vi.spyOn(runner, 'run');
    const app = newApp(runner);
    const [a, b, c] = [await newUser(app), await newUser(app), await newUser(app)];
    const first = a.plan();
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    const second = b.plan();
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    const third = await c.plan();
    expect([third.status, third.code]).toEqual([503, 'PLANNER_BUSY']);
    expect(await MealPlanModel.countDocuments({ userId: c.id })).toBe(0);
    expect([(await first).status, (await second).status]).toEqual([201, 201]);
    expect((await c.plan()).status).toBe(201);
  });
});

describe('when the worker stops', () => {
  it.each<[string, string, () => Worker]>([
    ['a crash', 'PLANNER_FAILED', crashing],
    ['the worker ends by itself', 'PLANNER_FAILED', () => fakeWorker('process.exit(1)')],
    ['an error while planning', 'PLANNER_FAILED', () => fakeWorker('parentPort.postMessage({}); parentPort.removeAllListeners("message"); parentPort.on("message", () => parentPort.postMessage({ result: workerData }))', easyWeek)],
    ['the time limit', 'PLANNER_TIMEOUT', endless],
  ])('%s: a clear error, nothing saved, and "Try again" makes a new plan', async (_name, code, broken) => {
    const week = await aWeek();
    const runner = newRunner({ timeLimitMs: 1500, startWorker: inOrder(broken, () => answering(week)) });
    const user = await newUser(newApp(runner));
    // A double tap: both get the error.
    for (const { status, code: got } of await Promise.all([user.plan(), user.plan()])) expect([status, got]).toEqual([503, code]);
    expect(await MealPlanModel.countDocuments({ userId: user.id })).toBe(0);

    // The place of this user is free again, also for another kind of plan: never PLAN_RUNNING.
    expect((await user.plan({ cheaper: true })).status).toBe(201);
  });

  it('the plans in the line go on with a new worker', async () => {
    const week = await aWeek();
    const runner = newRunner({ startWorker: inOrder(crashing, () => answering(week)) });
    const input = {} as MakeWeekInput;
    const [first, second] = await Promise.allSettled([runner.run(input), runner.run(input)]);
    expect(first).toMatchObject({ status: 'rejected', reason: { code: 'PLANNER_FAILED' } });
    expect(second).toEqual({ status: 'fulfilled', value: week });
  });

  it('also after an error that is not from the worker, the place is free', async () => {
    const week = await aWeek();
    const user = await newUser(newApp(newRunner({ startWorker: () => answering(week) })), { healthEligible: false });
    expect((await user.plan()).code).toBe('NOT_ELIGIBLE');
    await ProfileModel.updateOne({ userId: user.id }, { healthEligible: true });
    expect((await user.plan({ cheaper: true })).status).toBe(201);
  });

  it('closing stops the thread and fails what is not ready', async () => {
    const runner = newRunner({ startWorker: endless });
    const plans = [runner.run({} as MakeWeekInput), runner.run({} as MakeWeekInput)].map((p) => p.catch((err: { code: string }) => err.code));
    await runner.close();
    expect(await Promise.all(plans)).toEqual(['PLANNER_FAILED', 'PLANNER_FAILED']);
    await expect(runner.run({} as MakeWeekInput)).rejects.toMatchObject({ code: 'PLANNER_FAILED' });
  });
});

describe('a change while the plan is made', () => {
  it.each<[string, (userId: string) => Promise<unknown>]>([
    ['the budget', (userId) => ProfileModel.updateOne({ userId }, { weeklyBudgetInr: 900 })],
    ['an allergy', (userId) => ProfileModel.updateOne({ userId }, { allergens: ['milk'] })],
    ['the food at home', async (userId) => PantryModel.create({ userId, items: [{ foodId: (await FoodModel.findOne().lean())!._id, grams: 500 }] })],
  ])('%s: nothing is saved, and "Try again" works', async (_name, change) => {
    const held = heldPlanner(await aWeek());
    const user = await newUser(newApp(held.planner));
    const plan = user.plan();
    await held.isRunning;
    await change(user.id);
    held.release();
    const { status, code } = await plan;
    expect([status, code]).toEqual([409, 'ANSWERS_CHANGED']);
    expect(await MealPlanModel.countDocuments({ userId: user.id })).toBe(0);

    const again = user.plan();
    await vi.waitFor(() => expect(held.run).toHaveBeenCalledTimes(2));
    held.release();
    expect((await again).status).toBe(201);
  });

  it('a deleted account: nothing is saved', async () => {
    const held = heldPlanner(await aWeek());
    const app = newApp(held.planner);
    const user = await newUser(app);
    const plan = user.plan();
    await held.isRunning;
    expect((await (app.locals.accountDeletion as AccountDeletion).start(user.id)).status).toBe('deleted');
    held.release();
    expect((await plan).status).toBe(401);
    expect(await MealPlanModel.countDocuments({ userId: user.id })).toBe(0);
    expect(await ProfileModel.countDocuments({ userId: user.id })).toBe(0);
  });
});

describe('logs', () => {
  it('have the code and the time of a crash, and no health or food data', async () => {
    const lines: string[] = [];
    const logger = pino({ level: 'trace' }, { write: (line: string) => void lines.push(line) });
    const user = await newUser(newApp(newRunner({ logger, startWorker: crashing }), logger), { allergens: ['gluten'], dislikes: ['Karela'] });
    expect((await user.plan()).code).toBe('PLANNER_FAILED');
    const all = lines.join('');
    expect(lines.map((line) => JSON.parse(line) as Json).find((line) => line.msg === 'Planner stopped')).toMatchObject({ code: 'PLANNER_FAILED', ms: expect.any(Number) });
    for (const word of ['gluten', 'Karela', 'Secret Dish', 'allergens', 'weightKg', 'rawGrams', 'dietType']) expect(all).not.toContain(word);
  });
});

it('the real worker starts from source', async () => {
  const worker = startPlanWorker();
  await new Promise((resolve, reject) => { worker.once('online', () => resolve(undefined)); worker.once('error', reject); });
  await worker.terminate();
});
