import { plainFruitOf } from './plainFruit.js';
import type { FoodLookup, PlannerRecipe } from './types.js';

/** Smallest portion of a serving: 2 rotis when the serving has 3. */
export const MIN_PORTION = 2 / 3;
export const MAX_PORTION = 1.5;
/** Only for dishes where two servings on one plate are normal at home (see `allowsDouble`). */
export const DOUBLE_PORTION = 2;

/** A 40 g roti is made from about 30 g of raw flour. */
const ROTI_FLOUR_GRAMS = 30;
const EGG_GRAMS = 50;
const EGGS = /^eggs?\b(?! white)/i;

const isRotiUnit = (unit: string) => /roti|chapati|chapatti|phulka/i.test(unit);
const isPieceUnit = (unit: string) => /piece|\bpc\b|pcs/i.test(unit);

const servingOf = (recipe: PlannerRecipe) => ({
  unit: recipe.serving?.unit ?? 'serving',
  quantity: recipe.serving && recipe.serving.quantity > 0 ? recipe.serving.quantity : 1,
});

/** Things on the plate that are never cut: how many are in ONE serving. */
interface WholeItems {
  rotis: number;
  eggs: number;
  /** The dish is only this fruit, such as "guava". */
  fruit?: string;
}

/**
 * Rotis and eggs that are part of a dish measured in plates ("Egg Curry with Roti"), from the raw grams and the food names.
 * Rotis only count when the dish name says there are rotis, because flour is also used for halwa and ladoo.
 */
function wholeItemsOf(recipe: PlannerRecipe, foods: FoodLookup): WholeItems {
  // Nobody checked how many rotis or eggs are on the plate of a user's own dish, so nothing is said about them.
  if (recipe.isOwn) return { rotis: 0, eggs: 0 };
  const count = (name: RegExp, each: number) => {
    const grams = recipe.ingredients.filter((i) => name.test(foods[i.foodId]?.name ?? '')).reduce((sum, i) => sum + i.rawGrams, 0);
    return grams > 0 ? Math.max(1, Math.round(grams / each)) : 0;
  };
  // Bhakri and roti next to a dish are counted from its sides, and they are in the name of the meal.
  const hasRotis = !recipe.plain && !isRotiUnit(servingOf(recipe).unit) && /\b(roti|poli|chapati|phulka)s?\b/i.test(recipe.name);
  // A home recipe can have 1½ eggs for one person: that is not a whole number to count.
  const eggs = recipe.ingredients.filter((i) => EGGS.test(foods[i.foodId]?.name ?? '')).reduce((sum, i) => sum + i.rawGrams, 0) / EGG_GRAMS;
  const wholeEggs = Math.abs(eggs - Math.round(eggs)) <= 0.1;
  return { rotis: hasRotis ? count(/atta|wheat flour/i, ROTI_FLOUR_GRAMS) : 0, eggs: wholeEggs ? count(EGGS, EGG_GRAMS) : 0, fruit: plainFruitOf(recipe, foods)?.name.toLowerCase() };
}

/** Two servings are a normal plate for a plain katori of dal or sabzi, and for a single roti roll. Nothing else. */
function allowsDouble(recipe: PlannerRecipe): boolean {
  const { unit, quantity } = servingOf(recipe);
  if (quantity !== 1) return false;
  return isRotiUnit(unit) || (/katori/i.test(unit) && recipe.tags.some((tag) => tag === 'dal' || tag === 'sabzi'));
}

const PLURALS: Array<[RegExp, string]> = [
  [/roti/, 'rotis'],
  [/chapati/, 'chapatis'],
  [/phulka/, 'phulkas'],
  [/piece/, 'pieces'],
  [/glass/, 'glasses'],
  [/plate/, 'plates'],
];

function unitLabel(unit: string, quantity: number): string {
  const u = unit.trim();
  if (quantity <= 1) return u; // "1 roti", "½ katori"
  const lower = u.toLowerCase();
  const last = lower.split(/\s+/).pop() ?? '';
  for (const [pattern, plural] of PLURALS) {
    if (pattern.test(lower)) return pattern.test(last) ? u.slice(0, u.length - last.length) + plural : u;
  }
  return u; // katori and unknown units stay as they are
}

const FRACTIONS: Array<[number, string]> = [
  [1 / 4, '¼'],
  [1 / 3, '⅓'],
  [1 / 2, '½'],
  [2 / 3, '⅔'],
  [3 / 4, '¾'],
];

/** 1.5 -> "1½", 0.75 -> "¾", 3 -> "3". Other fractions show as a short decimal. */
export function formatQuantity(quantity: number): string {
  const whole = Math.floor(quantity + 1e-9);
  const fraction = quantity - whole;
  if (Math.abs(fraction) < 1e-9) return String(whole);
  const symbol = FRACTIONS.find(([value]) => Math.abs(fraction - value) < 1e-3)?.[1];
  if (symbol) return whole === 0 ? symbol : `${whole}${symbol}`;
  return String(Math.round(quantity * 100) / 100);
}

export interface FittedPortion {
  /** Multiplier on the recipe serving. Nutrition, cost, recipe grams and the grocery list all use this one number. */
  portion: number;
  /** For example "3 rotis", "1¼ katori" or "1⅓ plates (4 rotis, 4 eggs)". */
  homeMeasure: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  costInr: number;
}

/** "1 guava (117 g to eat)" or "1 bowl papaya (145 g to eat)": without peel, as the numbers count it. */
function fruitMeasure(recipe: PlannerRecipe, fruit: string, portion: number, amount: number, unit: string): string {
  const what = isPieceUnit(unit) ? `${fruit}${amount > 1 ? 's' : ''}` : `${unitLabel(unit, amount)} ${fruit}`;
  return `${formatQuantity(amount)} ${what} (${Math.round(recipe.ingredients[0]!.rawGrams * portion)} g to eat)`;
}

/** One portion of a recipe. All numbers are computed from the recipe, never typed by hand. */
function portionOf(recipe: PlannerRecipe, exactPortion: number, whole: WholeItems): FittedPortion {
  const { unit, quantity } = servingOf(recipe);
  // Rounded first, so the numbers here and the grams in the recipe and grocery list come from the same stored portion.
  const portion = Math.round(exactPortion * 1000) / 1000;
  const parts = (['rotis', 'eggs'] as const).flatMap((kind) => {
    const n = Math.round(whole[kind] * exactPortion);
    return n === 0 ? [] : [`${n} ${n === 1 ? kind.slice(0, -1) : kind}`];
  });
  const amount = exactPortion * quantity;
  const label = recipe.isOwn && unit === 'serving' && amount > 1 ? 'servings' : unitLabel(unit, amount);
  const n = recipe.nutrition;
  const scale = (value: number) => Math.round(value * portion * 10) / 10;
  return {
    portion,
    homeMeasure: whole.fruit ? fruitMeasure(recipe, whole.fruit, portion, amount, unit) : `${formatQuantity(amount)} ${label}${parts.length > 0 ? ` (${parts.join(', ')})` : ''}`,
    kcal: Math.round(n.kcal * portion),
    protein: scale(n.protein),
    carbs: scale(n.carbs),
    fat: scale(n.fat),
    costInr: Math.round(recipe.costPerServing * portion * 100) / 100,
  };
}

/**
 * Every portion of this recipe that looks normal at home, smallest first:
 * - rotis, pieces and eggs stay whole, also when they are part of a plate;
 * - katori, cup, glass, bowl, plate and any other unit move in quarters;
 * - from 2/3 to 1.5 of the serving, and up to 2 only where that is a normal serving.
 * `foods` gives the food names, which are needed to see the rotis and eggs on a plate.
 */
export function portionOptions(recipe: PlannerRecipe, foods: FoodLookup = {}): readonly FittedPortion[] {
  let ofRecipe = knownOptions.get(foods);
  if (!ofRecipe) knownOptions.set(foods, (ofRecipe = new WeakMap()));
  let options = ofRecipe.get(recipe);
  if (!options) ofRecipe.set(recipe, (options = makeOptions(recipe, foods)));
  return options;
}

/** The same dishes are asked for again and again while a week is built. Recipes and foods do not change after they are loaded. */
const knownOptions = new WeakMap<FoodLookup, WeakMap<PlannerRecipe, readonly FittedPortion[]>>();

function makeOptions(recipe: PlannerRecipe, foods: FoodLookup): FittedPortion[] {
  const { unit, quantity } = servingOf(recipe);
  const whole = wholeItemsOf(recipe, foods);
  const counts = [isRotiUnit(unit) || isPieceUnit(unit) ? quantity : 0, ...(recipe.sideParts ?? []).map((s) => s.pieces ?? 0), whole.rotis, whole.eggs].filter((n) => n > 0);
  // The amount that moves in steps: the first whole item, or quarters of the serving measure.
  const [base, step] = counts.length > 0 ? [counts[0]!, 1] : [quantity, 0.25];
  const max = allowsDouble(recipe) ? DOUBLE_PORTION : MAX_PORTION;
  const isWhole = (n: number) => Math.abs(n - Math.round(n)) < 1e-6;

  const options: FittedPortion[] = [];
  for (let k = Math.max(1, Math.ceil((MIN_PORTION * base - 1e-9) / step)); k * step <= max * base + 1e-9; k++) {
    const portion = (k * step) / base;
    if (counts.every((n) => isWhole(n * portion))) options.push(portionOf(recipe, portion, whole));
  }
  // A serving that cannot move in whole steps (half a piece) stays as it is.
  return options.length > 0 ? options : [portionOf(recipe, 1, whole)];
}

/** The numbers of a portion that was chosen before (a stored plan). Also works for a portion that is no longer offered. */
export function portionAt(recipe: PlannerRecipe, portion: number, foods: FoodLookup = {}): FittedPortion {
  return portionOptions(recipe, foods).find((option) => Math.abs(option.portion - portion) < 1e-3) ?? portionOf(recipe, portion, wholeItemsOf(recipe, foods));
}

/** The portion from this list that gets closest to `targetKcal`. Equal distance: the smaller one. */
export function closestPortion(recipe: PlannerRecipe, targetKcal: number, options: readonly FittedPortion[]): FittedPortion {
  const wanted = recipe.nutrition.kcal > 0 ? targetKcal / recipe.nutrition.kcal : 1;
  return options.reduce((best, option) =>
    Math.abs(option.portion - wanted) < Math.abs(best.portion - wanted) - 1e-9 ? option : best,
  );
}

/** The normal home portion that gets closest to `targetKcal`. */
export function fitPortion(recipe: PlannerRecipe, targetKcal: number, foods: FoodLookup = {}): FittedPortion {
  return closestPortion(recipe, targetKcal, portionOptions(recipe, foods));
}
