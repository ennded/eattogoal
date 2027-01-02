import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import {
  PROTEIN_G_PER_KG_FLOOR,
  PROTEIN_SHORT_MIN_PERCENT,
  PROTEIN_SHORT_WARNING,
  balanceWeek,
  buildGroceryList,
  buildWeek,
  calculateTargets,
  createRng,
  isOtherVersion,
  portionOptions,
  scaleIngredients,
  soyaProblems,
  sumNeeds,
  summarizeWeek,
  weekCalorieGap,
  type BalanceOptions,
  type ActivityLevel,
  type MainGoal,
  type PlanContext,
  type Sex,
  type WeekDay,
} from '@eat2goal/shared';
import { ProfileModel } from '../../models/Profile.js';
import { importSampleData } from '../../seed.js';
import { startMongoMemory, stopMongoMemory } from '../../test/mongoMemory.js';
import { loadPlannerContext } from './plannerContext.js';

// Do whole weeks from the real sample recipes meet the targets? All users here are made up.
const NOW = new Date('2026-06-15T06:00:00Z');
const MONDAY = '2026-06-15';

interface Body { sex: Sex; age: number; heightCm: number; weightKg: number; activity: ActivityLevel }
const BODIES: Body[] = [
  { sex: 'female', age: 28, heightCm: 155, weightKg: 52, activity: 'sitting' },
  { sex: 'female', age: 35, heightCm: 160, weightKg: 65, activity: 'light' },
  { sex: 'female', age: 40, heightCm: 162, weightKg: 80, activity: 'light' },
  { sex: 'male', age: 25, heightCm: 168, weightKg: 60, activity: 'light' },
  { sex: 'male', age: 30, heightCm: 172, weightKg: 72, activity: 'light' },
  { sex: 'male', age: 38, heightCm: 175, weightKg: 85, activity: 'sitting' },
  { sex: 'male', age: 28, heightCm: 178, weightKg: 78, activity: 'active' },
];
/** Light to heavy, sitting to active: also the users whose targets are hard to reach. */
const ALL_BODIES: Body[] = [
  ...BODIES,
  ...([['female', 157, [48, 56, 65, 80]], ['male', 171, [58, 68, 78, 92]]] as const).flatMap(([sex, heightCm, weights]) =>
    weights.flatMap((weightKg) => (['sitting', 'light', 'active'] as const).map((activity) => ({ sex, age: 31, heightCm, weightKg, activity }))),
  ),
];

beforeAll(async () => {
  await startMongoMemory();
  const read = async (name: string) => JSON.parse(await readFile(new URL(`../../../data/${name}.json`, import.meta.url), 'utf-8')) as unknown[];
  await importSampleData(
    { foods: await read('foods'), portionMeasures: await read('portionMeasures'), groceryItems: await read('groceryItems'), recipes: [...(await read('recipes')), ...(await read('realRecipes'))] },
    { approveRecipes: true },
  );
}, 300_000);
afterAll(stopMongoMemory);

async function contextFor(mainGoal: MainGoal, dietType: string, body: Body, extra: Record<string, unknown> = {}): Promise<PlanContext> {
  const { activity, ...rest } = body;
  const profile = new ProfileModel({
    userId: new Types.ObjectId(), mainGoal, addOns: [], ...rest, activityLevel: activity, workoutDaysPerWeek: 2, dietType,
    allergens: [], dislikes: [], foodStyle: 'home', region: 'pan_indian', weeklyBudgetInr: 1500, householdSize: 1,
    targets: calculateTargets({ ...body, mainGoal, addOns: [], indianAdjustment: false }), ...extra,
  });
  return loadPlannerContext(profile, NOW, NOW);
}

const weekOf = (context: PlanContext, seed: number, treatMealsPerWeek = 0) => buildWeek({ ...context, weekStart: MONDAY, treatMealsPerWeek }, createRng(seed));
const percentPassing = (days: WeekDay[]) => (100 * days.filter((d) => d.checkPassed).length) / days.length;
type Weeks = { context: PlanContext; days: WeekDay[] }[];
const built = new Map<string, Weeks>();
/** Only our own dishes, or the home recipes with their sides too. Both must meet the targets. */
type Pool = 'our dishes' | 'with home recipes';
const POOLS: Pool[] = ['our dishes', 'with home recipes'];
const inPool = (context: PlanContext, pool: Pool): PlanContext => (pool === 'our dishes' ? { ...context, recipes: context.recipes.filter((r) => !r.fromSource) } : context);
/** Each set of weeks is built once, because more than one test looks at it. */
async function weeksOf(pool: Pool, goal: MainGoal, diet: string, bodies = BODIES, allergens: string[] = []): Promise<Weeks> {
  const key = [pool, goal, diet, bodies.length, ...allergens].join();
  if (!built.has(key)) {
    const contexts = (await Promise.all(bodies.map((body) => contextFor(goal, diet, body, { allergens })))).map((c) => inPool(c, pool));
    built.set(key, contexts.map((context, i) => ({ context, days: weekOf(context, i + 1).days })));
  }
  return built.get(key)!;
}
const soyaIn = ({ context, days }: Weeks[number]) => soyaProblems(days, context.recipes, context.foods);

describe.each(POOLS)('weeks meet calories, protein and fat: %s', (pool) => {
  // Veg and non-veg, every goal. No user is left out.
  it.each([
    ['lose', 'veg'], ['lose', 'nonveg'], ['gain', 'veg'], ['gain', 'nonveg'], ['build_muscle', 'veg'], ['build_muscle', 'nonveg'], ['eat_healthy', 'veg'], ['eat_healthy', 'nonveg'],
  ] as const)('%s, %s: at least 95%% of days', async (goal, diet) => {
    const weeks = await weeksOf(pool, goal, diet, ALL_BODIES);
    expect(percentPassing(weeks.flatMap((w) => w.days))).toBeGreaterThanOrEqual(95);
    expect(weeks.flatMap(soyaIn)).toEqual([]);
  }, 120_000);

  it.each([
    ['lose', 'jain'], ['gain', 'jain'], ['build_muscle', 'jain'], ['eat_healthy', 'jain'], ['lose', 'vegan'], ['gain', 'vegan'], ['build_muscle', 'vegan'], ['eat_healthy', 'vegan'],
  ] as const)('%s, %s: at least 90%% of days, inside the soya limits', async (goal, diet) => {
    const weeks = await weeksOf(pool, goal, diet);
    expect(percentPassing(weeks.flatMap((w) => w.days))).toBeGreaterThanOrEqual(90);
    expect(weeks.flatMap(soyaIn)).toEqual([]);
  }, 120_000);

  it('veg "lose" with a soy allergy: at least 95% of days, without any soya', async () => {
    const weeks = await weeksOf(pool, 'lose', 'veg', BODIES, ['soy']);
    expect(percentPassing(weeks.flatMap((w) => w.days))).toBeGreaterThanOrEqual(95);
    for (const { context, days } of weeks) {
      const withSoya = new Set(context.recipes.filter((r) => r.allergens.includes('soy')).map((r) => r.id));
      expect(days.flatMap((d) => d.meals).filter((m) => withSoya.has(m.recipeId!))).toEqual([]);
    }
  }, 120_000);

  it.each(
    (['gluten', 'mustard'] as const).flatMap((allergy) => (['veg', 'nonveg'] as const).flatMap((diet) => (['lose', 'gain', 'build_muscle', 'eat_healthy'] as const).map((goal) => [allergy, diet, goal] as const))),
  )('%s allergy, %s, %s: at least 95 percent of days, and only safe dishes', async (allergy, diet, goal) => {
    const weeks = await weeksOf(pool, goal, diet, BODIES, [allergy]);
    expect(percentPassing(weeks.flatMap((w) => w.days))).toBeGreaterThanOrEqual(95);
    for (const { context, days } of weeks) {
      const recipes = new Map(context.recipes.map((r) => [r.id, r]));
      for (const meal of days.flatMap((d) => d.meals).filter((m) => m.kind === 'recipe')) expect(recipes.get(meal.recipeId!)!.allergens).not.toContain(allergy);
    }
  }, 120_000);

  it('a veg day that misses the targets misses protein only, and is "a bit short" only inside the limits', async () => {
    for (const goal of ['lose', 'build_muscle'] as const) {
      for (const { context, days } of await weeksOf(pool, goal, 'veg', ALL_BODIES)) {
        for (const day of days.filter((d) => !d.checkPassed)) {
          expect(day.failedRules).toEqual(['protein']);
          const inside = day.totals.protein >= Math.max(PROTEIN_SHORT_MIN_PERCENT * context.targets.protein, PROTEIN_G_PER_KG_FLOOR * context.weightKg!);
          expect(day.warnings.includes(PROTEIN_SHORT_WARNING)).toBe(goal === 'lose' && inside);
        }
      }
    }
  }, 120_000);

  it('also with treat meals, an allergy and a small budget', async () => {
    const contexts = [
      [await contextFor('eat_healthy', 'veg', BODIES[1]!), 2],
      [await contextFor('eat_healthy', 'veg', BODIES[4]!, { allergens: ['peanut'] }), 0],
      [await contextFor('gain', 'nonveg', BODIES[3]!, { weeklyBudgetInr: 800 }), 0],
    ] as const;
    for (const [loaded, treats] of contexts) {
      const context = inPool(loaded, pool);
      const { days } = weekOf(context, 3, treats);
      expect(percentPassing(days)).toBe(100);
      const allergens = new Set(context.profile.allergens);
      const recipes = new Map(context.recipes.map((r) => [r.id, r]));
      for (const meal of days.flatMap((d) => d.meals).filter((m) => m.kind === 'recipe')) {
        expect(recipes.get(meal.recipeId!)!.allergens.some((a) => allergens.has(a))).toBe(false);
      }
    }
  }, 120_000);
});

describe('home recipes with sides', () => {
  const names = (context: PlanContext) => new Map(context.recipes.map((r) => [r.id, r]));

  const breakfasts = /^(Anda Bhurji|Akuri|Paneer Bhurji|Tofu Bhurji|Moong or Matki Usal) with/;

  it('are really planned, as one meal, at lunch and dinner, and four of them at breakfast', async () => {
    const weeks = (await Promise.all((['veg', 'nonveg'] as const).map((diet) => weeksOf('with home recipes', 'eat_healthy', diet, ALL_BODIES)))).flat();
    const meals = weeks.flatMap(({ days }) => days.flatMap((d) => d.meals));
    const withSides = meals.filter((m) => m.sides);
    expect(withSides.length).toBeGreaterThan(20);
    expect(withSides.every((m) => m.name.includes(' with '))).toBe(true);
    expect(withSides.filter((m) => m.slot === 'snack' || (m.slot === 'breakfast' && !breakfasts.test(m.name)))).toEqual([]);
    for (const slot of ['breakfast', 'lunch', 'dinner']) expect(withSides.some((m) => m.slot === slot), slot).toBe(true);
  }, 120_000);

  it('never two versions of a dish in one week', async () => {
    for (const diet of ['veg', 'nonveg', 'jain', 'vegan']) {
      for (const { context, days } of await weeksOf('with home recipes', 'eat_healthy', diet, diet === 'veg' || diet === 'nonveg' ? ALL_BODIES : BODIES)) {
        const recipes = names(context);
        const planned = days.flatMap((d) => d.meals).flatMap((m) => recipes.get(m.recipeId ?? '') ?? []);
        for (const a of planned) for (const b of planned) expect(isOtherVersion(a, b), `${a.name} and ${b.name}`).toBe(false);
      }
    }
  }, 120_000);

  it('rajma is with rice for everyone, and snacks, breakfasts, salads and full rice dishes have no side', async () => {
    const context = await contextFor('eat_healthy', 'nonveg', BODIES[1]!, { region: 'north_indian' });
    const byName = (start: string) => context.recipes.find((r) => r.fromSource && r.name.startsWith(start))!;
    expect(byName('Rajma with').sides).toEqual(['rice']);
    for (const r of context.recipes.filter((x) => x.sides && !breakfasts.test(x.name))) expect(r.mealTypes.filter((slot) => slot !== 'lunch' && slot !== 'dinner'), r.name).toEqual([]);
    for (const name of ['Masale Bhat', 'Tehri', 'Kanda Pohe', 'Kosambari', 'Khamang Kakdi', 'Rajma Sundal', 'Bisi Bele Bath']) expect(byName(name).sides, name).toBeUndefined();
  });

  it('anda bhurji, akuri, paneer and tofu bhurji and usal are a breakfast with bread only, and with bhakri for a gluten allergy', async () => {
    for (const [allergens, breads] of [[[], ['roti', 'poli']], [['gluten'], ['bhakri']]] as const) {
      const context = await contextFor('eat_healthy', 'nonveg', BODIES[1]!, { allergens: [...allergens] });
      const dishes = context.recipes.filter((r) => r.fromSource && breakfasts.test(r.name));
      expect(dishes).toHaveLength(5);
      for (const r of dishes) {
        expect(r.mealTypes, r.name).toEqual(expect.arrayContaining(['breakfast', 'dinner']));
        expect(r.sides, r.name).toHaveLength(1);
        expect(breads, r.name).toContain(r.sides![0]);
      }
    }
  });

  it('a gluten allergy gets bhakri or rice, never roti or poli', async () => {
    const context = await contextFor('eat_healthy', 'veg', BODIES[1]!, { allergens: ['gluten'] });
    const paired = context.recipes.filter((r) => r.sides);
    expect(paired.length).toBeGreaterThan(50);
    expect(paired.filter((r) => r.sides!.some((s) => s === 'roti' || s === 'poli'))).toEqual([]);
    const batata = context.recipes.find((r) => r.name.startsWith('Batatyachi Bhaji'))!;
    expect(batata.sides![0]).toBe('bhakri');
    expect(batata.allergens).not.toContain('gluten');
  });
});

describe('the average of the week', () => {
  // Without a budget limit: with one, a week may stay further away (see balanceWeek.test.ts).
  const noPrices: BalanceOptions = { price: () => buildGroceryList([], [], []), limitInr: Infinity };
  it.each(['lose', 'eat_healthy', 'gain'] as const)('%s: within 3 percent of the target, or the closest safe week, and no day gets worse', async (goal) => {
    let [within, all] = [0, 0];
    for (const diet of ['veg', 'nonveg', 'jain']) {
      const weeks = await weeksOf('with home recipes', goal, diet);
      for (const { context, days } of weeks) {
        const first = { weekStart: MONDAY, days, misses: 0, ...summarizeWeek(days, context.profile) };
        const { week, stoppedBy } = await balanceWeek(first, { ...context, weekStart: MONDAY }, noPrices);
        const gap = Math.abs(weekCalorieGap(week.days, context.targets.calories));
        all += 1;
        if (stoppedBy === null) {
          within += 1;
          expect(gap).toBeLessThanOrEqual(0.03);
        } else {
          // Such as a target at the calorie floor, or portions that are all at their largest.
          expect(['floor', 'no_dish'], `${goal} ${diet} ${context.targets.calories}`).toContain(stoppedBy);
          expect(gap).toBeLessThanOrEqual(Math.abs(weekCalorieGap(days, context.targets.calories)));
        }
        week.days.forEach((day, i) => {
          expect(day.failedRules.filter((rule) => !days[i]!.failedRules.includes(rule))).toEqual([]);
          expect(day.totals.kcal).toBeGreaterThanOrEqual(Math.min(context.calorieFloor, days[i]!.totals.kcal));
        });
        expect(soyaProblems(week.days, context.recipes, context.foods)).toEqual([]);
        const planned = week.days.flatMap((d) => d.meals).flatMap((m) => context.recipes.find((r) => r.id === m.recipeId) ?? []);
        for (const a of planned) for (const b of planned) expect(isOtherVersion(a, b)).toBe(false);
      }
    }
    expect(within / all).toBeGreaterThanOrEqual(0.9);
  }, 120_000);
});

describe('one portion everywhere', () => {
  it('nutrition, cost, recipe grams and grocery needs all use the stored portion, and it is a normal home portion', async () => {
    const context = await contextFor('build_muscle', 'nonveg', BODIES[4]!);
    const recipes = new Map(context.recipes.map((r) => [r.id, r]));
    const sides = new Map(context.sides!.map((s) => [s.id, s]));
    const { days } = weekOf(context, 5);
    const grams = new Map<string, number>();
    for (const meal of days.flatMap((d) => d.meals)) {
      if (meal.kind === 'side') {
        grams.set(meal.recipeId!, (grams.get(meal.recipeId!) ?? 0) + sides.get(meal.recipeId!)!.rawGrams * meal.portion);
        continue;
      }
      const recipe = recipes.get(meal.recipeId!)!;
      expect(portionOptions(recipe, context.foods).map((o) => o.portion)).toContain(meal.portion);
      expect(meal.kcal).toBe(Math.round(recipe.nutrition.kcal * meal.portion));
      expect(meal.protein).toBeCloseTo(recipe.nutrition.protein * meal.portion, 0);
      expect(Math.abs(meal.costInr - recipe.costPerServing * meal.portion)).toBeLessThan(0.01);
      const named = recipe.ingredients.filter((i) => i.rawGrams > 0).map((i) => ({ ...i, name: i.foodId }));
      for (const shown of scaleIngredients(named, meal.portion)) {
        const raw = recipe.ingredients.find((i) => i.foodId === shown.foodId)!.rawGrams * meal.portion;
        expect(Math.abs(shown.rawGrams - raw)).toBeLessThanOrEqual(0.5); // whole grams on the recipe screen
        grams.set(shown.foodId, (grams.get(shown.foodId) ?? 0) + raw);
      }
    }
    const needs = sumNeeds(days, { recipes: context.recipes, sides: context.sides!, mealSides: context.mealSides }, 1);
    expect(needs.length).toBe(grams.size);
    for (const need of needs) expect(Math.abs(need.grams - grams.get(need.foodId)!)).toBeLessThanOrEqual(0.06);
  }, 120_000);
});
