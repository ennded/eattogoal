import { mealSplit } from '../nutrition/mealSplit.js';
import type { MealSideId, MealType } from '../schemas/enums.js';
import { BUDGET_WARNING, PROTEIN_SHORT_WARNING, SLOTS, buildDay, type BuiltDay, type DayContext, type DayTotals } from './buildDay.js';
import { filterRecipes, rejectReason, slotCalorieShare } from './filter.js';
import { isOtherVersion } from './pairMeal.js';
import { isPlainFruit } from './plainFruit.js';
import { portionOptions } from './portion.js';
import { mainProteinSource } from './proteinSource.js';
import { pickWeighted } from './rng.js';
import type { MealEaten } from './score.js';
import { SOYA_LIMITS, hasSoya, soyaPortionFits } from './soya.js';
import type { PlannerProfile, PlannerRecipe, ProteinSource, Rng } from './types.js';

export const WEEK_DAYS = 7;
/** About 1 in 5 meals is a recipe the user has never eaten. */
export const NEW_MEAL_SHARE = 0.2;
/** A day keeps at least two real meals: at most this many treats (and new-to-you picks) per day. */
export const MAX_TREATS_PER_DAY = 2;
export const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

/** A week with a day that misses the targets is built again up to this many times in total. The best week is returned. */
export const MAX_WEEK_TRIES = 4;

export const VARIETY_WARNING = 'Not enough recipes for variety: some meals repeat more than we would like';

/** A pinned meal: this recipe goes on this weekday and slot. weekday 0 = Monday ... 6 = Sunday. */
export interface WeekPin {
  recipeId: string;
  weekday: number;
  slot: MealType;
}

export type WeekContext = Omit<DayContext, 'forced' | 'fixedPortions' | 'treatSlots' | 'proteinSourcesThisWeek' | 'excludeRecipeIds' | 'onlyIfPassing' | 'saveRecipeIds'> & {
  /** First day of the plan as YYYY-MM-DD. */
  weekStart: string;
  /** Every recipe the user has ever eaten (from meal history). Liked recipes and `recentMeals` count too. */
  eatenRecipeIds?: string[];
  pins?: WeekPin[];
  /** How many meal slots to leave as a treat (no recipe). */
  treatMealsPerWeek?: number;
  /** "Foods I want": Food ids, first wish first. */
  wantFoodIds?: string[];
};

export interface WeekMeal {
  slot: MealType;
  kind: 'recipe' | 'side' | 'treat';
  /** null for a treat meal. */
  recipeId: string | null;
  /** What is eaten with the dish, as it was planned. Missing: the dish alone, also on older plans. */
  sides?: MealSideId[];
  name: string;
  portion: number;
  homeMeasure: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  costInr: number;
  /** A recipe the user has never eaten. */
  isNewRecipe: boolean;
  isTreat: boolean;
  isPinned: boolean;
  /** An extra dish next to the planned one: added by the user, or a fruit from `addFruit`. Missing on the planned dish, and on older plans. */
  isAdded?: boolean;
  /** The user's own dish. Missing on a recipe of ours. */
  isOwn?: boolean;
}

export interface WeekDay {
  /** YYYY-MM-DD */
  date: string;
  /** 0 = Monday ... 6 = Sunday */
  weekday: number;
  meals: WeekMeal[];
  /** Totals of the recipes and sides. A treat meal is not in here. */
  totals: DayTotals;
  /** Calories set aside for the treat meals of this day. */
  treatKcal: number;
  proteinMet: boolean;
  checkPassed: boolean;
  failedRules: string[];
  warnings: string[];
  reasons: string[];
}

export interface WeekAverages {
  /** Per day, recipes and sides only. */
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  costInr: number;
  /** Per day, calories set aside for treat meals. */
  treatKcal: number;
}

export interface BuiltWeek {
  weekStart: string;
  days: WeekDay[];
  averages: WeekAverages;
  /** What the week's groceries may cost for the whole household. */
  estimatedGroceryCostInr: number;
  newMealCount: number;
  treatCount: number;
  warnings: string[];
  /** How far the days are from their targets, added up. 0 = every day meets them all. */
  misses: number;
}

interface Cell {
  day: number;
  slot: MealType;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const round1 = (n: number) => Math.round(n * 10) / 10;

function shuffle<T>(items: T[], rng: Rng): T[] {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  return list;
}

/** Picks `count` cells, spread over the days: first one per day (in a random day order), then a second, and so on. */
function pickSpread(free: Cell[], count: number, maxPerDay: number, rng: Rng, weight: (slot: MealType) => number): Cell[] {
  const chosen: Cell[] = [];
  const perDay = new Array<number>(WEEK_DAYS).fill(0);
  let pool = [...free];
  while (chosen.length < count) {
    const days = shuffle([0, 1, 2, 3, 4, 5, 6], rng).filter((d) => perDay[d]! < maxPerDay && pool.some((c) => c.day === d));
    if (days.length === 0) break;
    for (const d of days) {
      if (chosen.length >= count) break;
      const options = pool.filter((c) => c.day === d);
      const cell = pickWeighted(options, options.map((c) => weight(c.slot)), rng);
      chosen.push(cell);
      perDay[d] = perDay[d]! + 1;
      pool = pool.filter((c) => c !== cell);
    }
  }
  return chosen;
}

/** 0 to 1: how much a recipe looks like something the user liked (shared ingredients, shared style). */
function similarity(recipe: PlannerRecipe, liked: PlannerRecipe[]): number {
  let best = 0;
  // Only the dishes: the same roti next to two dishes does not make them alike.
  const mine = new Set((recipe.plain ?? recipe).ingredients.map((i) => i.foodId));
  for (const other of liked) {
    const theirs = new Set((other.plain ?? other).ingredients.map((i) => i.foodId));
    const shared = [...mine].filter((id) => theirs.has(id)).length;
    const union = new Set([...mine, ...theirs]).size;
    const jaccard = union === 0 ? 0 : shared / union;
    const sharedStyle = recipe.styles.some((s) => other.styles.includes(s)) ? 0.2 : 0;
    best = Math.max(best, jaccard + sharedStyle);
  }
  return best;
}

export type WeekSummary = Pick<BuiltWeek, 'averages' | 'estimatedGroceryCostInr' | 'newMealCount' | 'treatCount'> & {
  /** Warnings that come from the numbers (budget, targets). */
  warnings: string[];
};

/** Only protein is short, inside the "a bit short" limits. The day carries the warning, so stored plans work too. */
const isShortDay = (day: Pick<WeekDay, 'checkPassed' | 'warnings'>) => !day.checkPassed && day.warnings.includes(PROTEIN_SHORT_WARNING);

/** The week's numbers and the warnings that follow from them. Used after building a week and after swapping a meal. */
export function summarizeWeek(days: WeekDay[], profile: Pick<PlannerProfile, 'householdSize' | 'weeklyBudgetInr' | 'budgetByList'>): WeekSummary {
  const warnings: string[] = [];
  const sum = (pick: (day: WeekDay) => number) => days.reduce((s, day) => s + pick(day), 0);
  const people = Math.max(1, profile.householdSize);
  const estimatedGroceryCostInr = Math.round(sum((day) => day.totals.costInr) * people);
  if (days.some((day) => day.warnings.includes(BUDGET_WARNING))) warnings.push(BUDGET_WARNING);
  if (!profile.budgetByList && estimatedGroceryCostInr > profile.weeklyBudgetInr) {
    warnings.push(`This week may cost about Rs ${estimatedGroceryCostInr}, over your budget of Rs ${profile.weeklyBudgetInr}`);
  }
  const short = days.filter(isShortDay).length;
  if (short > 0) warnings.push(`${PROTEIN_SHORT_WARNING} on ${short} day${short === 1 ? '' : 's'}`);
  const failing = days.filter((day) => !day.checkPassed && !isShortDay(day) && day.meals.some((m) => !m.isTreat)).length;
  if (failing > 0) warnings.push(`${failing} day${failing === 1 ? '' : 's'} do${failing === 1 ? 'es' : ''} not fully meet your targets`);
  return {
    averages: {
      kcal: Math.round(sum((d) => d.totals.kcal) / WEEK_DAYS),
      protein: round1(sum((d) => d.totals.protein) / WEEK_DAYS),
      carbs: round1(sum((d) => d.totals.carbs) / WEEK_DAYS),
      fat: round1(sum((d) => d.totals.fat) / WEEK_DAYS),
      costInr: Math.round((sum((d) => d.totals.costInr) / WEEK_DAYS) * 100) / 100,
      treatKcal: Math.round(sum((d) => d.treatKcal) / WEEK_DAYS),
    },
    estimatedGroceryCostInr,
    newMealCount: days.reduce((n, day) => n + day.meals.filter((m) => m.isNewRecipe).length, 0),
    treatCount: days.reduce((n, day) => n + day.meals.filter((m) => m.isTreat).length, 0),
    warnings,
  };
}

/** True for the warnings that `summarizeWeek` makes. After a swap they are replaced by new ones. */
export function isNumberWarning(text: string): boolean {
  return text === BUDGET_WARNING || /^Protein is a bit short on \d+ days?$/.test(text) || /^This week may cost about Rs /.test(text) || /^\d+ days? do(es)? not fully meet your targets$/.test(text);
}

/** The week with other days: its numbers and number warnings are worked out again. */
export function withDays(week: BuiltWeek, days: WeekDay[], misses: number, profile: PlannerProfile): BuiltWeek {
  const { warnings, ...numbers } = summarizeWeek(days, profile);
  return { ...week, days, ...numbers, misses, warnings: [...week.warnings.filter((w) => !isNumberWarning(w)), ...warnings] };
}

/** Every recipe the user has eaten or liked. An empty set means a brand-new user, for whom nothing is marked "new". */
export function eatenRecipeSet(context: Pick<WeekContext, 'eatenRecipeIds' | 'recentMeals' | 'likedRecipeIds'>): Set<string> {
  return new Set([...(context.eatenRecipeIds ?? []), ...(context.recentMeals ?? []).map((m) => m.recipeId), ...(context.likedRecipeIds ?? [])]);
}

/** Turns a built day into a week day: meals in slot order, with treat meals in their slot. */
export function toWeekDay(
  built: BuiltDay,
  options: {
    date: string;
    weekday: number;
    isNewRecipe: (recipeId: string) => boolean;
    isPinned: (slot: MealType, recipeId: string) => boolean;
    extraReasons?: string[];
  },
): WeekDay {
  const meals: WeekMeal[] = [];
  for (const slot of SLOTS) {
    const treat = built.treats.find((t) => t.slot === slot);
    if (treat) {
      meals.push({ slot, kind: 'treat', recipeId: null, name: 'Treat meal', portion: 1, homeMeasure: 'Your choice', kcal: treat.kcal, protein: 0, carbs: 0, fat: 0, costInr: 0, isNewRecipe: false, isTreat: true, isPinned: false });
    }
    for (const m of built.meals.filter((x) => x.slot === slot)) {
      meals.push({
        slot,
        kind: m.kind,
        recipeId: m.recipeId,
        ...(m.sides ? { sides: m.sides } : {}),
        name: m.name,
        portion: m.portion,
        homeMeasure: m.homeMeasure,
        kcal: m.kcal,
        protein: m.protein,
        carbs: m.carbs,
        fat: m.fat,
        costInr: m.costInr,
        isNewRecipe: m.kind === 'recipe' && options.isNewRecipe(m.recipeId),
        isTreat: false,
        isPinned: m.kind === 'recipe' && options.isPinned(slot, m.recipeId),
      });
    }
  }
  return {
    date: options.date,
    weekday: options.weekday,
    meals,
    totals: built.totals,
    treatKcal: built.treats.reduce((s, t) => s + t.kcal, 0),
    proteinMet: built.proteinMet,
    checkPassed: built.checkPassed,
    failedRules: built.failedRules,
    warnings: built.warnings,
    reasons: [...built.reasons, ...(options.extraReasons ?? [])],
  };
}

function dateText(startMs: number, dayIndex: number): string {
  return new Date(startMs + dayIndex * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Builds a 7-day plan from `buildDay`, with variety:
 * - pinned recipes go on their weekday and slot first;
 * - a recipe appears at most 2 times a week (liked ones 2, other recipes once when there are enough recipes), never on back-to-back days;
 * - main protein sources rotate across the week;
 * - about 1 in 5 meals is "new to you" (never eaten), chosen to look like recipes the user liked;
 * - soya and tofu stay inside `SOYA_LIMITS`, also with pins;
 * - `treatMealsPerWeek` slots are left as treat meals (no recipe, calories noted);
 * - a day that misses the targets may use recipes for the second time, or drop its "new to you" pick;
 * - too few recipes gives a warning and a partly empty day, never a crash.
 * If a day still misses the targets, the week is built again (up to `MAX_WEEK_TRIES` times in total) and the best one is returned.
 * Same seed, same week.
 */
export function buildWeek(context: WeekContext, rng: Rng): BuiltWeek {
  // Recipes that were used up in an earlier try. The next try keeps them for the days that cannot do without them.
  const usedUp = new Set<string>();
  let best = buildWeekOnce(context, rng, []);
  // The first day had every recipe to choose from. If no day at all reaches the targets, another try cannot help.
  if (!best.week.days.some((d) => d.checkPassed)) return best.week;
  let last = best;
  let noGain = 0;
  for (let i = 1; i < MAX_WEEK_TRIES && best.misses > 0 && noGain < 2; i++) {
    const seen = new Set<string>();
    for (const meal of last.week.days.flatMap((d) => d.meals)) {
      if (meal.kind !== 'recipe') continue;
      if (seen.has(meal.recipeId!)) usedUp.add(meal.recipeId!);
      seen.add(meal.recipeId!);
    }
    last = buildWeekOnce(context, rng, [...usedUp]);
    if (last.misses < best.misses) {
      best = last;
      noGain = 0;
    } else {
      noGain += 1;
    }
  }
  return best.week;
}

/**
 * The recipes of this week: of two versions of the same dish (ours and one from a source) only one stays. A pinned one wins,
 * then the only one this user may eat, then chance, so another week or another try can have the other one.
 */
function oneVersionEach(context: WeekContext, pinned: PlannerRecipe[], rng: Rng): PlannerRecipe[] {
  const profile = { ...context.profile, budgetByList: true };
  const usable = (r: PlannerRecipe) => r.mealTypes.some((slot) => rejectReason(r, profile, slot, { now: context.now, slotCalorieShare: 1 }) === null);
  const out = new Set<PlannerRecipe>();
  for (const dish of [...new Set(context.recipes.flatMap((r) => r.sameDish ?? []))].sort()) {
    const versions = context.recipes.filter((r) => r.sameDish === dish);
    const sourced = versions.filter((r) => r.fromSource);
    const ours = versions.filter((r) => !r.fromSource);
    if (sourced.length === 0 || ours.length === 0) continue;
    const pin = pinned.find((r) => r.sameDish === dish);
    const canSourced = sourced.some(usable);
    const keepSourced = pin ? Boolean(pin.fromSource) : canSourced && ours.some(usable) ? rng() < 0.5 : canSourced;
    for (const r of keepSourced ? ours : sourced) out.add(r);
  }
  return out.size === 0 ? context.recipes : context.recipes.filter((r) => !out.has(r));
}

function buildWeekOnce(context: WeekContext, rng: Rng, saveRecipeIds: string[]): { week: BuiltWeek; misses: number } {
  const startMs = Date.parse(`${context.weekStart}T00:00:00Z`);
  if (Number.isNaN(startMs)) throw new RangeError('weekStart must be a date like 2026-06-15');
  const startWeekday = (new Date(startMs).getUTCDay() + 6) % 7; // Monday = 0
  const weekdayOf = (day: number) => (startWeekday + day) % 7;
  const dayOfWeekday = (weekday: number) => (weekday - startWeekday + 7) % 7;
  const nowDay = Date.UTC(context.now.getUTCFullYear(), context.now.getUTCMonth(), context.now.getUTCDate());
  const startOffset = Math.max(0, Math.round((startMs - nowDay) / DAY_MS));

  const warnings: string[] = [];
  const warn = (text: string) => {
    if (!warnings.includes(text)) warnings.push(text);
  };

  const recipesById = new Map(context.recipes.map((r) => [r.id, r]));
  const liked = new Set(context.likedRecipeIds ?? []);
  const likedRecipes = [...liked].map((id) => recipesById.get(id)).filter((r): r is PlannerRecipe => r !== undefined);
  const history = context.recentMeals ?? [];
  const eatenEver = eatenRecipeSet(context);
  // A brand-new user has eaten nothing, so "new to you" would mean every meal. Then there is no "new" at all.
  const hasHistory = eatenEver.size > 0;
  const split = mealSplit(context.targets);

  // ---- 1. Pins ----
  const pinned: Array<Partial<Record<MealType, PlannerRecipe>>> = Array.from({ length: WEEK_DAYS }, () => ({}));
  const futurePins = new Map<string, number>();
  const pinnedSoyaDays = new Set<number>();
  const pinOptions = { now: context.now, ignoreBudget: true };
  for (const pin of context.pins ?? []) {
    const recipe = recipesById.get(pin.recipeId);
    if (!Number.isInteger(pin.weekday) || pin.weekday < 0 || pin.weekday > 6) continue;
    const day = dayOfWeekday(pin.weekday);
    if (!recipe) {
      warn('A pinned recipe could not be found, so it was left out');
      continue;
    }
    const fits = filterRecipes([recipe], context.profile, pin.slot, { ...pinOptions, slotCalorieShare: slotCalorieShare(split, pin.slot) }).length === 1;
    if (!fits) {
      if (recipe.hidden) {
        warn(`Pinned ${recipe.name} on ${WEEKDAY_NAMES[pin.weekday]} was left out because we no longer suggest it`);
        continue;
      }
      warn(`Pinned ${recipe.name} on ${WEEKDAY_NAMES[pin.weekday]} was left out because it no longer fits your diet, allergies or dislikes`);
      continue;
    }
    if (pinned.some((slots) => Object.values(slots).some((other) => isOtherVersion(other, recipe)))) {
      warn(`Pinned ${recipe.name} on ${WEEKDAY_NAMES[pin.weekday]} was left out because another version of this dish is pinned too`);
      continue;
    }
    if (pinned[day]![pin.slot]) {
      warn(`Two pins use ${WEEKDAY_NAMES[pin.weekday]} ${pin.slot}, so only the first was kept`);
      continue;
    }
    if (hasSoya(recipe)) {
      const soyaToday = Object.entries(pinned[day]!).filter(([slot, r]) => hasSoya(r) && (slot === 'snack') === (pin.slot === 'snack')).length;
      const maxToday = pin.slot === 'snack' ? SOYA_LIMITS.maxSnacksPerDay : SOYA_LIMITS.maxMainMealsPerDay;
      if (soyaToday >= maxToday || (!pinnedSoyaDays.has(day) && pinnedSoyaDays.size >= SOYA_LIMITS.maxDaysPerWeek)) {
        warn(`Pinned ${recipe.name} on ${WEEKDAY_NAMES[pin.weekday]} was left out because the week would have too much soya`);
        continue;
      }
      pinnedSoyaDays.add(day);
    }
    pinned[day]![pin.slot] = recipe;
    futurePins.set(recipe.id, (futurePins.get(recipe.id) ?? 0) + 1);
  }
  for (const [id, count] of futurePins) {
    if (count > 2) warn(`${recipesById.get(id)!.name} is pinned ${count} times, more than twice a week`);
  }
  for (let d = 0; d < WEEK_DAYS - 1; d++) {
    const today = Object.values(pinned[d]!).map((r) => r.id);
    const tomorrow = Object.values(pinned[d + 1]!).map((r) => r.id);
    if (today.some((id) => tomorrow.includes(id))) warn('A recipe is pinned on two days in a row');
  }

  // One version of each dish for the whole week.
  const weekRecipes = oneVersionEach(context, pinned.flatMap((slots) => Object.values(slots)), rng).filter((r) => !isPlainFruit(r, context.foods));

  // ---- 2. Treat cells ----
  const freeCells: Cell[] = [];
  for (let day = 0; day < WEEK_DAYS; day++) for (const slot of SLOTS) if (!pinned[day]![slot]) freeCells.push({ day, slot });
  const treatWanted = Math.max(0, Math.floor(context.treatMealsPerWeek ?? 0));
  const treatWeight: Record<MealType, number> = { dinner: 3, lunch: 2, snack: 2, breakfast: 1 };
  const treatCells = pickSpread(freeCells, treatWanted, MAX_TREATS_PER_DAY, rng, (slot) => treatWeight[slot]);
  if (treatCells.length < treatWanted) warn(`Only ${treatCells.length} treat meals fit in the week (you asked for ${treatWanted})`);
  const treatByDay: MealType[][] = Array.from({ length: WEEK_DAYS }, () => []);
  for (const cell of treatCells) treatByDay[cell.day]!.push(cell.slot);

  // ---- 3. "New to you" cells ----
  const treatKey = new Set(treatCells.map((c) => `${c.day}-${c.slot}`));
  const placeable = freeCells.filter((c) => !treatKey.has(`${c.day}-${c.slot}`));
  const placeableCount = placeable.length + pinned.reduce((n, p) => n + Object.keys(p).length, 0);
  const newTarget = hasHistory ? Math.round(placeableCount * NEW_MEAL_SHARE) : 0;
  const newCells = pickSpread(placeable, newTarget, MAX_TREATS_PER_DAY, rng, () => 1);
  const newByDay: MealType[][] = Array.from({ length: WEEK_DAYS }, () => []);
  for (const cell of newCells) newByDay[cell.day]!.push(cell.slot);
  let newPlaced = 0;

  // ---- 4. Days without soya ----
  // Chosen before the days are built and spread over the week, so the days without soya are not always the last ones.
  const soyaFreeDays = new Set<number>();
  const mayBeFree = shuffle([0, 1, 2, 3, 4, 5, 6].filter((d) => !pinnedSoyaDays.has(d)), rng);
  for (const apart of [true, false]) {
    for (const d of mayBeFree) {
      if (soyaFreeDays.size >= WEEK_DAYS - SOYA_LIMITS.maxDaysPerWeek) break;
      if (apart && (soyaFreeDays.has(d - 1) || soyaFreeDays.has(d + 1))) continue;
      soyaFreeDays.add(d);
    }
  }

  // ---- 5. Build the days ----
  const placedCount = new Map<string, number>();
  const used = (id: string) => (placedCount.get(id) ?? 0) + (futurePins.get(id) ?? 0);
  const sourcesThisWeek: ProteinSource[] = [];
  const planned: Array<{ recipeId: string; day: number }> = [];
  let yesterdayIds: string[] = [];
  const days: WeekDay[] = [];
  let misses = 0;
  const poolOf = (stage: 1 | 2 | 3, day: number) =>
    weekRecipes.filter((r) => {
      if (soyaFreeDays.has(day) && hasSoya(r)) return false;
      const cap = stage === 3 ? 2 : liked.has(r.id) ? 2 : 1;
      if (used(r.id) >= cap) return false;
      if (stage === 1 && hasHistory && !eatenEver.has(r.id)) return false;
      return true;
    });

  for (let d = 0; d < WEEK_DAYS; d++) {
    const treatToday = treatByDay[d]!;
    const forced: Partial<Record<MealType, PlannerRecipe>> = { ...pinned[d] };
    const pinnedSlots = new Set(Object.keys(forced) as MealType[]);
    const tomorrowPins = Object.values(pinned[d + 1] ?? {}).map((r) => r.id);
    const exclude = new Set<string>([...yesterdayIds, ...tomorrowPins.filter((id) => !Object.values(forced).some((r) => r.id === id))]);
    const extraReasons: string[] = [];

    // New-to-you picks for this day
    const newSlots = new Set<MealType>();
    for (const slot of newByDay[d]!) {
      const takenToday = new Set(Object.values(forced).map((r) => r.id));
      const soyaMains = Object.entries(forced).filter(([other, r]) => other !== 'snack' && hasSoya(r)).length;
      const soyaAllowed = (r: PlannerRecipe, at: MealType) => {
        if (!hasSoya(r)) return true;
        if (soyaFreeDays.has(d)) return false;
        if (at !== 'snack') return soyaMains < SOYA_LIMITS.maxMainMealsPerDay;
        return SOYA_LIMITS.maxSnacksPerDay > 0 && portionOptions(r, context.foods).some((o) => soyaPortionFits(r, at, o.portion, context.foods));
      };
      const options = filterRecipes(weekRecipes, context.profile, slot, { now: context.now, slotCalorieShare: slotCalorieShare(split, slot) }).filter(
        (r) => !eatenEver.has(r.id) && used(r.id) === 0 && !exclude.has(r.id) && !takenToday.has(r.id) && soyaAllowed(r, slot),
      );
      if (options.length === 0) continue;
      const scored = options.map((r) => ({ r, sim: similarity(r, likedRecipes) })).sort((a, b) => b.sim - a.sim || a.r.id.localeCompare(b.r.id));
      const similar = scored.filter((o) => o.sim > 0);
      const top = (similar.length > 0 ? similar : scored).slice(0, 5);
      const choice = pickWeighted(top, top.map((o) => o.sim + 0.05), rng);
      forced[slot] = choice.r;
      newSlots.add(slot);
      extraReasons.push(`${slot}: ${choice.r.name} is new to you${choice.sim > 0 && likedRecipes.length > 0 ? ', and looks like something you liked' : ''}`);
    }

    const recentMeals: MealEaten[] = [
      ...history.map((m) => ({ recipeId: m.recipeId, daysAgo: m.daysAgo + startOffset + d })),
      ...planned.filter((p) => p.day < d).map((p) => ({ recipeId: p.recipeId, daysAgo: d - p.day })),
    ];
    const expected = SLOTS.length - treatToday.length;
    const pinnedOnly = { ...pinned[d] };
    let best: { built: BuiltDay; filled: number; stage: 1 | 2 | 3; forced: typeof forced } | null = null;
    // First unused recipes with the "new to you" picks, then without those picks, then recipes for the second time.
    const rounds = ([[1, forced], [2, forced], [2, pinnedOnly], [3, forced], [3, pinnedOnly]] as const)
      .map(([stage, picks]) => {
        const pool = poolOf(stage, d);
        return { stage, picks, pool, key: [...pool.map((r) => r.id), '|', ...Object.values(picks).map((r) => r.id)].join(',') };
      })
      .filter((round, i, all) => all.findIndex((r) => r.key === round.key) === i); // same choices as before: nothing new to try
    for (const { stage, picks, pool } of rounds) {
      const built = buildDay(
        { ...context, recipes: pool, forced: picks, treatSlots: treatToday, proteinSourcesThisWeek: sourcesThisWeek, excludeRecipeIds: [...exclude], recentMeals, saveRecipeIds, onlyIfPassing: stage !== rounds.at(-1)!.stage || picks !== rounds.at(-1)!.picks },
        rng,
      );
      const filled = built.meals.filter((m) => m.kind === 'recipe').length;
      if (best === null || filled > best.filled || (filled === best.filled && built.misses < best.built.misses)) {
        best = { built, filled, stage, forced: picks };
      }
      if (filled >= expected && built.checkPassed) break;
    }
    const { built, filled: bestFilled, stage: bestStage, forced: usedForced } = best!;
    misses += built.misses;
    if (bestStage === 3) warn(VARIETY_WARNING);
    if (bestFilled < expected) {
      warn(VARIETY_WARNING);
      warn(`Not enough recipes to fill every meal on ${WEEKDAY_NAMES[weekdayOf(d)]}`);
    }

    // Bookkeeping for the next days
    const recipeMeals = built.meals.filter((m) => m.kind === 'recipe');
    for (const meal of recipeMeals) {
      placedCount.set(meal.recipeId, (placedCount.get(meal.recipeId) ?? 0) + 1);
      planned.push({ recipeId: meal.recipeId, day: d });
      const recipe = recipesById.get(meal.recipeId);
      if (recipe) sourcesThisWeek.push(mainProteinSource(recipe, context.foods));
    }
    for (const recipe of Object.values(pinned[d]!)) futurePins.set(recipe.id, (futurePins.get(recipe.id) ?? 1) - 1);
    newPlaced += [...newSlots].filter((slot) => recipeMeals.some((m) => m.slot === slot && m.recipeId === usedForced[slot]?.id)).length;
    yesterdayIds = built.meals.map((m) => m.recipeId);

    days.push(
      toWeekDay(built, {
        date: dateText(startMs, d),
        weekday: weekdayOf(d),
        isNewRecipe: (id) => hasHistory && !eatenEver.has(id),
        isPinned: (slot, id) => pinnedSlots.has(slot) && usedForced[slot]?.id === id,
        extraReasons,
      }),
    );
  }

  if (newPlaced < newTarget) warn('Not enough new recipes to show you something new in every 5th meal');

  // ---- 5. Week numbers and warnings ----
  const { warnings: numberWarnings, ...numbers } = summarizeWeek(days, context.profile);
  numberWarnings.forEach(warn);
  return { week: { weekStart: context.weekStart, days, ...numbers, warnings, misses }, misses };
}
