import { fork } from 'node:child_process';
import crypto from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFile, writeFile } from 'node:fs/promises';
import pino from 'pino';
import { calculateTargets, dishesWith, type ActivityLevel, type MainGoal, type PlannerRecipe, type Sex } from '@eat2goal/shared';
import { createApp } from '../app.js';
import { FoodModel } from '../models/Food.js';
import { GroceryItemModel } from '../models/GroceryItem.js';
import { MealPlanModel } from '../models/MealPlan.js';
import { PantryModel } from '../models/Pantry.js';
import { RecipeModel } from '../models/Recipe.js';
import { UserModel } from '../models/User.js';
import { signAccessToken } from '../routes/auth/jwtUtils.js';
import { importSampleData } from '../seed.js';
import { MockGoalParser } from '../services/goal/GoalParser.js';
import { openBuiltWith, openWantedNotes } from '../services/planner/builtWith.js';
import { updateProfile } from '../services/profile/profileStore.js';
import { ConsoleSmsProvider } from '../services/sms/SmsProvider.js';
import { startMongoMemory, stopMongoMemory } from '../test/mongoMemory.js';
import { readAllRecipes, readDataFile } from './checkRecipes.js';

/**
 * Do the home recipes make plans better? Builds weeks for made-up users through the real API, with our dishes only and with
 * the home recipes too, and prints a table. It uses a database in memory and the files in data/ with mock prices. It never
 * reads .env, so it cannot reach a real database.
 *
 *   npm run measure-plans --workspace=@eat2goal/api                    all 7 made-up bodies, each with 2 random seeds (some minutes)
 *   npm run measure-plans --workspace=@eat2goal/api -- --bodies 1      a quick look, 1 seed
 * More options: --leave-out-doubles (without the 18 versions in LEFT_OUT), --only after, --processes 1 (low on memory), --save file.json,
 * --want "Oats,Tofu" (only this: how often foods from "Foods I want" are in the week, each alone and all together),
 * --against file.json (with --only after: compares with weeks that an earlier version of the code saved)
 */
interface Row { group: string; label: string; goal?: MainGoal; diet?: string; allergens?: string[]; region?: string }
const NONVEG = { diet: 'nonveg' };
/** One thing at a time is different from the first row. */
export const ROWS: Row[] = [
  { group: 'Base', label: 'Eat healthy, veg, no allergy, North' },
  { group: 'Goal', label: 'Lose weight', goal: 'lose' },
  { group: 'Goal', label: 'Gain weight', goal: 'gain' },
  { group: 'Goal', label: 'Build muscle', goal: 'build_muscle' },
  { group: 'Diet', label: 'Egg', diet: 'egg' },
  { group: 'Diet', label: 'Non-veg', ...NONVEG },
  { group: 'Diet', label: 'Jain', diet: 'jain' },
  { group: 'Diet', label: 'Vegan', diet: 'vegan' },
  { group: 'Allergy', label: 'Milk', allergens: ['milk'] },
  { group: 'Allergy', label: 'Gluten', allergens: ['gluten'] },
  { group: 'Allergy', label: 'Peanut', allergens: ['peanut'] },
  { group: 'Allergy', label: 'Tree nuts', allergens: ['tree_nut'] },
  { group: 'Allergy', label: 'Soy', allergens: ['soy'] },
  { group: 'Allergy', label: 'Mustard', allergens: ['mustard'] },
  { group: 'Allergy', label: 'Sesame', allergens: ['sesame'] },
  { group: 'Allergy', label: 'Egg (non-veg user)', allergens: ['egg'], ...NONVEG },
  { group: 'Allergy', label: 'Fish (non-veg user)', allergens: ['fish'], ...NONVEG },
  { group: 'Region', label: 'South', region: 'south_indian' },
  { group: 'Region', label: 'Maharashtrian', region: 'maharashtrian' },
  { group: 'Region', label: 'West', region: 'west_indian' },
  { group: 'Region', label: 'East & North-East', region: 'east_indian' },
];
const BODIES: { sex: Sex; age: number; heightCm: number; weightKg: number; activity: ActivityLevel }[] = [
  { sex: 'female', age: 28, heightCm: 155, weightKg: 52, activity: 'sitting' },
  { sex: 'female', age: 35, heightCm: 160, weightKg: 65, activity: 'light' },
  { sex: 'female', age: 40, heightCm: 162, weightKg: 80, activity: 'light' },
  { sex: 'male', age: 25, heightCm: 168, weightKg: 60, activity: 'light' },
  { sex: 'male', age: 30, heightCm: 172, weightKg: 72, activity: 'light' },
  { sex: 'male', age: 38, heightCm: 175, weightKg: 85, activity: 'sitting' },
  { sex: 'male', age: 28, heightCm: 178, weightKg: 78, activity: 'active' },
];
const BUDGETS = [1000, 1500];
/** One version of each of the 18 double dishes, chosen by the owner. The data files still have them all. `home` also stays draft: see data/approve-home-dishes.txt. */
export const LEFT_OUT = {
  home: ['Kadhi', 'Pithla', 'Chawli Usal', 'Masale Bhat', 'Thayir Sadam', 'Bisi Bele Bath', 'Kosambari', 'Keerai Kootu', 'Rajma', 'Aloo Gobi', 'Paneer Bhurji', 'Palak Paneer', 'Anda Bhurji', 'Soya Chunks Curry', 'Chicken Curry', 'Anda Masala'],
  ours: ['Varan Bhaat', 'Pesarattu with Dahi'],
};
const isLeftOut = (r: { name: string; sameDish?: string; source?: unknown }) =>
  r.sameDish !== undefined && (r.source ? LEFT_OUT.home : LEFT_OUT.ours).includes(r.name.split(' (')[0]!);
type Pool = 'before' | 'after';

interface Job { row: number; body: number; seed: number; budget: number; basics: boolean; pool: Pool; leaveOut: boolean; /** Names for "Foods I want". */ want?: string[] }
interface Result extends Job {
  plan: boolean;
  daysPass: boolean;
  kcalClose: boolean;
  fitsBudget: boolean;
  listInr: number;
  ms: number;
  dishes: string[];
  /** Every meal with its portion and numbers, to compare two versions of the code exactly. */
  week: string;
  /** Share of the planned dishes that are home recipes. Fruit next to a meal is not a planned dish. */
  homeShare: number;
  /** Vegetables and fruit, raw grams per day. Fruit without peel, as it is eaten. */
  vegGrams: number;
  /** Part of `vegGrams`. */
  potatoGrams: number;
  fruitGrams: number;
  /** Food name -> what the week uses, and the full packs to buy. */
  foods: Record<string, { usedInr: number; packsInr: number }>;
  /** Each food of `want` -> meals with it in the week. */
  wanted?: Record<string, number>;
  wantedNotes?: string[];
}

const JWT_SECRET = 'mock-jwt-secret-32-characters-long!!';
const NOW = new Date('2026-06-15T06:00:00Z');
let server: Server | undefined;
let base = '';
let prices = new Map<string, number>();
let pool: Pool | undefined;
let userCount = 0;

async function start(): Promise<void> {
  await startMongoMemory();
  await importSampleData(
    { foods: await readDataFile('foods'), portionMeasures: await readDataFile('portionMeasures'), groceryItems: await readDataFile('groceryItems'), recipes: await readAllRecipes() },
    { approveRecipes: true },
  );
  const names = new Map((await FoodModel.find().select('name').lean()).map((f) => [f._id.toString(), f.name]));
  prices = new Map((await GroceryItemModel.find().lean()).flatMap((g) => g.foodIds.map((id) => [names.get(id.toString())!, g.pricePer100g] as const)));
  const app = createApp({
    webOrigin: 'http://localhost:5173', logger: pino({ level: 'silent' }), isProduction: false, jwtSecret: JWT_SECRET, jwtRefreshSecret: 'mock-refresh-secret-32-chars-long!!',
    otpSecret: 'mock-otp-secret-16c', smsProvider: new ConsoleSmsProvider(), goalParser: new MockGoalParser(), healthEncryptionKey: 'a'.repeat(64), now: () => NOW,
  });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server!.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
}

async function stop(): Promise<void> {
  server?.closeAllConnections();
  server?.close();
  await stopMongoMemory();
}

/** The API picks a random seed. Here the same user gets the same seeds before and after, so a run can be repeated. */
function fixSeeds(first: number): void {
  let next = first;
  (crypto as { randomInt: unknown }).randomInt = () => (next = (next + 7919) % 2 ** 32);
  syncBuiltinESMExports();
}

/* eslint-disable @typescript-eslint/no-explicit-any */
async function run(job: Job): Promise<Result> {
  const row = ROWS[job.row]!;
  const { activity, ...body } = BODIES[job.body]!;
  if (pool !== job.pool) {
    await RecipeModel.updateMany({ source: { $exists: true } }, { status: job.pool === 'after' ? 'approved' : 'draft' });
    const doubles = (await RecipeModel.find({ sameDish: { $exists: true } }).lean()).filter(isLeftOut);
    if (doubles.length !== 18) throw new Error(`${doubles.length} dishes to leave out, expected 18`);
    if (job.leaveOut && job.pool === 'after') await RecipeModel.updateMany({ _id: { $in: doubles.map((d) => d._id) } }, { status: 'draft' });
    else await RecipeModel.updateMany({ _id: { $in: doubles.filter((d) => !d.source).map((d) => d._id) } }, { status: 'approved' });
    pool = job.pool;
  }
  const mainGoal = row.goal ?? 'eat_healthy';
  const user = await UserModel.create({ phone: `+91770${String(++userCount).padStart(7, '0')}`, role: 'user', tokenVersion: 0 });
  const answers = {
    mainGoal, addOns: [], ...body, activityLevel: activity, workoutDaysPerWeek: 2, dietType: row.diet ?? 'veg', allergens: row.allergens ?? [], dislikes: [],
    foodStyle: 'home', region: row.region ?? 'north_indian', weeklyBudgetInr: job.budget, householdSize: 1, treatMealsPerWeek: 0, healthEligible: true, dataProcessingConsent: true,
    aboutYouComplete: true, targets: calculateTargets({ ...BODIES[job.body]!, mainGoal, addOns: [], indianAdjustment: false }),
    ...(job.want ? { wantFoodIds: (await FoodModel.find({ name: { $in: job.want } }).select('_id').lean()).map((f) => f._id) } : {}),
  };
  await updateProfile(user._id.toString(), (profile) => void Object.assign(profile, answers), { create: true });
  const token = signAccessToken(user._id.toString(), 'user', JWT_SECRET);
  const call = async (method: string, url: string) => {
    const response = await fetch(`${base}${url}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, ...(method === 'POST' ? { body: '{}' } : {}) });
    return { status: response.status, body: (await response.json()) as any };
  };
  if (job.basics) {
    // One shop pack of each of the 10 foods on the "What do you have at home?" screen: what the app suggests.
    const { items } = (await call('GET', '/pantry/staples')).body;
    await PantryModel.create({ userId: user._id, items: items.map((i: any) => ({ foodId: i.foodId, grams: i.packGrams })) });
  }
  fixSeeds(1000 + 100 * job.seed + job.body);
  const from = performance.now();
  const made = await call('POST', '/plans');
  const ms = performance.now() - from;
  const none: Result = { ...job, plan: false, daysPass: false, kcalClose: false, fitsBudget: false, listInr: 0, ms, dishes: [], week: '', homeShare: 0, vegGrams: 0, potatoGrams: 0, fruitGrams: 0, foods: {} };
  if (made.status === 409 && made.body.error.code === 'NO_SAFE_PLAN') return none;
  if (made.status !== 201) throw new Error(`${row.label}: ${JSON.stringify(made.body)}`);
  const plan = (await MealPlanModel.findOne({ userId: user._id }).lean())!;
  const kcal = plan.days.reduce((sum, d) => sum + d.totals.kcal, 0) / plan.days.length;
  const foods: Result['foods'] = {};
  const grams = { vegetable: 0, fruit: 0, potato: 0 };
  const approved = await call('POST', `/plans/${plan._id.toString()}/approve`);
  const list = await call('GET', `/plans/${plan._id.toString()}/grocery-list`);
  if (approved.status !== 200 || list.status !== 200) throw new Error(`Grocery list: ${JSON.stringify([approved.body, list.body])}`);
  const names = new Map((await FoodModel.find().select('name category ediblePart').lean()).map((f) => [f._id.toString(), f]));
  for (const item of list.body.items) {
    const { name, category, ediblePart = 1 } = names.get(item.foodId)!;
    if (category === 'vegetable' || category === 'fruit') grams[category] += (item.neededGrams * ediblePart) / 7;
    if (name === 'Potato') grams.potato += item.neededGrams / 7;
    foods[name] = { usedInr: (item.neededGrams * (prices.get(name) ?? 0)) / 100, packsInr: item.costInr ?? 0 };
  }
  const dishes = plan.days.flatMap((d) => d.meals.filter((m) => m.kind === 'recipe' && !m.isAdded).map((m) => m.recipeId!.toString()));
  const wanted: Record<string, number> = {};
  if (job.want) {
    const recipes = (await RecipeModel.find({ status: 'approved' }).lean()).map((r) => ({ id: r._id.toString(), ingredients: r.ingredients.map((i) => ({ foodId: i.foodId.toString(), rawGrams: i.rawGrams })) })) as PlannerRecipe[];
    const planned = plan.days.flatMap((d) => d.meals.filter((m) => m.kind === 'recipe').map((m) => m.recipeId!.toString()));
    for (const [id, { name }] of names) {
      const ids = new Set(dishesWith(id, job.want.includes(name) ? recipes : []).map((r) => r.id));
      if (job.want.includes(name)) wanted[name] = planned.filter((p) => ids.has(p)).length;
    }
  }
  const home = new Set((await RecipeModel.find({ source: { $exists: true } }).select('_id').lean()).map((r) => r._id.toString()));
  return {
    ...none,
    plan: true,
    daysPass: plan.days.length === 7 && plan.days.every((d) => d.checkPassed),
    kcalClose: Math.abs(kcal / openBuiltWith(plan)!.calories - 1) <= 0.03,
    fitsBudget: plan.groceryAtBuild!.totalInr <= job.budget,
    listInr: plan.groceryAtBuild!.totalInr,
    dishes,
    week: JSON.stringify(plan.days.map((d) => d.meals.map((m) => [m.slot, m.kind, m.name, m.portion, m.kcal, m.protein, m.costInr, m.sides ?? []]))),
    homeShare: dishes.filter((id) => home.has(id)).length / dishes.length,
    vegGrams: grams.vegetable,
    potatoGrams: grams.potato,
    fruitGrams: grams.fruit,
    foods,
    ...(job.want ? { wanted, wantedNotes: openWantedNotes(plan) } : {}),
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Recipe ids are different in every process, so dishes leave as names. */
async function runAll(jobs: Job[]): Promise<Result[]> {
  await start();
  const names = new Map((await RecipeModel.find().select('name').lean()).map((r) => [r._id.toString(), r.name]));
  const results: Result[] = [];
  for (const job of [...jobs].sort((a, b) => a.pool.localeCompare(b.pool))) {
    const result = await run(job);
    results.push({ ...result, dishes: result.dishes.map((id) => names.get(id)!) });
  }
  await stop();
  return results;
}

function inProcess(jobs: Job[]): Promise<Result[]> {
  return new Promise((resolve, reject) => {
    const child = fork(fileURLToPath(import.meta.url), ['--worker']);
    let results: Result[] | undefined;
    child.on('message', (message) => { results = message as Result[]; });
    child.on('error', reject);
    child.on('exit', (code) => (results ? resolve(results) : reject(new Error(`A measuring process stopped with code ${code}`))));
    child.send(jobs);
  });
}

const percent = (list: Result[], of: (r: Result) => boolean) => Math.round((100 * list.filter(of).length) / list.length);

export function tableOf(results: Result[]): string[] {
  const lines = ['| | Weeks | All 7 days pass | Weekly calories within 3% | No safe plan | Rs 1,000, empty kitchen | Rs 1,000, basics at home | Rs 1,500, empty kitchen | Rs 1,500, basics at home | |', '|---|---|---|---|---|---|---|---|---|---|'];
  ROWS.forEach((row, index) => {
    const of = (p: Pool) => results.filter((r) => r.row === index && r.pool === p);
    const [before, after] = [of('before'), of('after')];
    if (before.length === 0 || after.length === 0) return;
    let worse = false;
    const cell = (filter: (r: Result) => boolean, hit: (r: Result) => boolean, lowIsGood = false) => {
      const [a, b] = [percent(before.filter(filter), hit), percent(after.filter(filter), hit)];
      const isWorse = lowIsGood ? b > a : b < a;
      if (isWorse) worse = true;
      return `${a}% → ${b}%${isWorse ? ' ▼' : ''}`;
    };
    const all = () => true;
    const money = [false, true];
    const cells = [
      cell(all, (r) => r.daysPass), cell(all, (r) => r.kcalClose), cell(all, (r) => !r.plan, true),
      ...BUDGETS.flatMap((budget) => money.map((basics) => cell((r) => r.budget === budget && r.basics === basics, (r) => r.fitsBudget))),
    ];
    lines.push(`| ${row.group}: ${row.label} | ${after.length} | ${cells.join(' | ')} | ${worse ? 'WORSE' : ''} |`);
  });
  return lines;
}

/** How often picked foods are in the week, for lose, gain and muscle. */
async function measureWanted(foods: string[], processes: number): Promise<void> {
  const sets = [...foods.map((f) => [f]), ...(foods.length > 1 ? [foods] : [])];
  const goals = ROWS.flatMap((r, i) => (r.group === 'Goal' ? [i] : []));
  const jobs = goals.flatMap((row) => BODIES.flatMap((_b, body) => [1500, 2500].flatMap((budget) => sets.map((want): Job => ({ row, body, seed: 0, budget, basics: false, pool: 'after', leaveOut: true, want })))));
  const results = (await Promise.all(Array.from({ length: processes }, (_, i) => inProcess(jobs.filter((_j, n) => n % processes === i))))).flat();
  const same = (a: string[], b: string[]) => a.join() === b.join();
  for (const row of goals) {
    for (const want of sets) {
      const list = results.filter((r) => r.row === row && same(r.want!, want));
      const made = list.filter((r) => r.plan);
      const times = want.map((f) => `${f} ${[0, 1, 2, 3, 4, 5].map((n) => made.filter((r) => Math.min(r.wanted![f]!, 5) === n).length).join('/')}`);
      console.log(`${ROWS[row]!.label} | weeks with 0/1/2/3/4/5+ meals: ${times.join(', ')} | ${made.length} weeks, all days pass ${percent(made, (r) => r.daysPass)}%, calories close ${percent(made, (r) => r.kcalClose)}%, in budget ${percent(made, (r) => r.fitsBudget)}%`);
    }
  }
  const notes = new Map<string, number>();
  for (const note of results.flatMap((r) => r.wantedNotes ?? [])) notes.set(note, (notes.get(note) ?? 0) + 1);
  console.log([...notes].sort((a, b) => b[1] - a[1]).map(([note, n]) => `${n} x ${note}`).join('\n'));
  // The slowest ones again, alone.
  const alone = await runAll([...results].sort((a, b) => b.ms - a.ms).slice(0, 6));
  const top = alone.sort((a, b) => b.ms - a.ms)[0]!;
  console.log(`Slowest plan: ${(top.ms / 1000).toFixed(1)} s (${ROWS[top.row]!.label}, Rs ${top.budget}, ${top.want!.join(', ')})`);
}

async function main(): Promise<void> {
  const at = process.argv.indexOf('--bodies');
  const bodies = at < 0 ? BODIES : BODIES.slice(0, Number(process.argv[at + 1]));
  const seeds = at < 0 ? [0, 1] : [0];
  const option = (name: string) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
  const leaveOut = process.argv.includes('--leave-out-doubles');
  const only = option('--only');
  const want = option('--want');
  if (want) return measureWanted(want.split(',').map((f) => f.trim()), Number(option('--processes') ?? 1));
  const against = option('--against');
  const made = (['before', 'after'] as const).filter((p) => only === undefined || only === p);
  if (against && made.join() !== 'after') throw new Error('--against needs --only after');
  /** What is printed. With --against the saved weeks are "before". */
  const pools: readonly Pool[] = against ? ['before', 'after'] : made;
  const jobs = ROWS.flatMap((_, row) =>
    bodies.flatMap((_b, body) => seeds.flatMap((seed) => BUDGETS.flatMap((budget) => [false, true].flatMap((basics) => made.map((p): Job => ({ row, body, seed, budget, basics, pool: p, leaveOut })))))),
  );
  // Half of the processors, and 400 MB of free memory for each process: the computer stays usable.
  const count = option('--processes') ? Number(option('--processes')) : Math.max(1, Math.min(6, Math.floor(os.cpus().length / 2), Math.floor(os.freemem() / 400e6)));
  console.log(`${jobs.length} plans in ${count} processes, database in memory`);
  const from = performance.now();
  const newResults = (await Promise.all(Array.from({ length: count }, (_, i) => inProcess(jobs.filter((_j, n) => Math.floor(n / made.length) % count === i))))).flat();
  console.log(`Took ${Math.round((performance.now() - from) / 1000)} s`);
  const file = option('--save');
  const inFolder = (name: string) => path.resolve(process.env.INIT_CWD ?? '.', name);
  if (file) await writeFile(inFolder(file), JSON.stringify(newResults));
  const saved = against ? (JSON.parse(await readFile(inFolder(against), 'utf8')) as Result[]).map((r): Result => ({ ...r, pool: 'before' })) : [];
  const results = [...saved, ...newResults];
  if (pools.length === 2) console.log(`\n${against ? `Before: ${against}. After: this code.` : 'Before: our dishes. After: with the home recipes.'} Budgets are for 1 person, full packs.\n${tableOf(results).join('\n')}`);

  const bill = (p: Pool, budget: number, basics: boolean) => {
    const list = results.filter((r) => r.pool === p && r.budget === budget && r.basics === basics && r.plan);
    return Math.round(list.reduce((sum, r) => sum + r.listInr, 0) / list.length);
  };
  if (pools.length === 2) console.log(`\nAverage grocery bill, before → after: ${BUDGETS.flatMap((b) => [false, true].map((basics) => `Rs ${b} ${basics ? 'basics at home' : 'empty kitchen'}: ${bill('before', b, basics)} → ${bill('after', b, basics)}`)).join('; ')}`);

  const mean = (list: Result[], of: (r: Result) => number) => list.reduce((sum, r) => sum + of(r), 0) / list.length;
  for (const p of pools) {
    const made = results.filter((r) => r.pool === p && r.plan);
    console.log(`\n${p}: vegetables ${Math.round(mean(made, (r) => r.vegGrams))} g (${Math.round(mean(made, (r) => r.potatoGrams))} g of it potato) and fruit ${Math.round(mean(made, (r) => r.fruitGrams))} g a day`);
    console.log(`  fruit, g a day: ${BUDGETS.flatMap((b) => [false, true].map((basics) => `Rs ${b} ${basics ? 'basics at home' : 'empty kitchen'} ${Math.round(mean(made.filter((r) => r.budget === b && r.basics === basics), (r) => r.fruitGrams))}`)).join(', ')}`);
    for (const [i, row] of ROWS.entries()) if (row.group === 'Region' || i === 0) console.log(`  home recipes, ${i === 0 ? 'North' : row.label}: ${Math.round(100 * mean(made.filter((r) => r.row === i), (r) => r.homeShare))}% of the meals`);
  }

  // Times from the run above are too long, because the processes slow each other down. The slowest ones run again, alone.
  const slowest = (p: Pool) => results.filter((r) => r.pool === p).sort((a, b) => b.ms - a.ms).slice(0, 8);
  const alone = await runAll(made.flatMap(slowest));
  for (const p of made) {
    const top = alone.filter((r) => r.pool === p).sort((a, b) => b.ms - a.ms)[0]!;
    console.log(`Slowest plan, ${p}: ${(top.ms / 1000).toFixed(1)} s (${ROWS[top.row]!.label}, Rs ${top.budget})`);
  }

  const lists = results.filter((r) => r.pool === 'after' && !r.basics && r.budget === 1500 && r.plan);
  const total = new Map<string, { used: number; packs: number; weeks: number }>();
  for (const { foods } of lists) {
    for (const [name, { usedInr, packsInr }] of Object.entries(foods)) {
      const t = total.get(name) ?? { used: 0, packs: 0, weeks: 0 };
      total.set(name, { used: t.used + usedInr, packs: t.packs + packsInr, weeks: t.weeks + 1 });
    }
  }
  const allPacks = [...total.values()].reduce((sum, t) => sum + t.packs, 0);
  console.log(`\nFoods whose sample price matters most (${lists.length} weeks after, Rs 1,500, empty kitchen)\n| Food | Sample price per 100 g | Packs, Rs per week | Share of the bill | Used, Rs per week | In weeks |\n|---|---|---|---|---|---|`);
  for (const [name, t] of [...total].sort((a, b) => b[1].packs - a[1].packs).slice(0, 20)) {
    console.log(`| ${name} | Rs ${prices.get(name) ?? '?'} | ${Math.round(t.packs / lists.length)} | ${((100 * t.packs) / allPacks).toFixed(1)}% | ${Math.round(t.used / lists.length)} | ${Math.round((100 * t.weeks) / lists.length)}% |`);
  }

  const recipes = await readAllRecipes() as { name: string; sameDish?: string; source?: object; hidden?: boolean }[];
  const times = (name: string) => results.filter((r) => r.pool === 'after').flatMap((r) => r.dishes).filter((d) => d === name).length;
  console.log('\nVersions of the same dish: how often each was planned after');
  for (const dish of new Set(recipes.flatMap((r) => r.sameDish ?? []))) {
    console.log(`${dish}: ${recipes.filter((r) => r.sameDish === dish).map((r) => `${r.source ? 'HOME ' : ''}${r.name}${r.hidden ? ' [hidden]' : ''} ${times(r.name)}`).join(' | ')}`);
  }
}

if (process.argv.includes('--worker')) {
  process.once('message', (jobs) => {
    runAll(jobs as Job[]).then((results) => process.send!(results, () => process.disconnect()), (error: unknown) => {
      console.error(error);
      process.exit(1);
    });
  });
} else if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  await main();
}
