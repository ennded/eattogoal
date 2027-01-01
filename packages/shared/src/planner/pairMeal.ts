import { isCurdFood, isPulseFood, mixesCurdAndPulse } from '../nutrition/curdAndPulse.js';
import { DIET_TYPE_RANK, type MealSideId } from '../schemas/enums.js';
import { sideFits } from './filter.js';
import type { FoodLookup, MealSide, PlannerProfile, PlannerRecipe } from './types.js';

// A curry, dal or sabzi is eaten with bhakri, roti or rice, and sometimes with dal or curd too. Here the dish and its sides
// become ONE recipe for the planner, so calories, cost, groceries, allergens, diet and Jain always count every part.

/** What one serving of each side is made of, in raw grams. The API adds the numbers from the Food table. */
export const MEAL_SIDES: Record<MealSideId, Pick<MealSide, 'name' | 'pieces' | 'ownAmount'> & { foods: { foodName: string; rawGrams: number }[] }> = {
  bhakri: { name: 'jowar bhakri', pieces: 2, foods: [{ foodName: 'Jowar Flour', rawGrams: 60 }] },
  poli: { name: 'poli', pieces: 2, foods: [{ foodName: 'Wheat Flour (Atta)', rawGrams: 60 }] },
  roti: { name: 'roti', pieces: 2, foods: [{ foodName: 'Wheat Flour (Atta)', rawGrams: 60 }] },
  rice: { name: 'rice', foods: [{ foodName: 'Rice', rawGrams: 60 }] },
  /** Our own amount, not from a source. */
  dal: { name: 'dal', ownAmount: true, foods: [{ foodName: 'Toor Dal', rawGrams: 30 }, { foodName: 'Sunflower Oil', rawGrams: 3 }] },
  curd: { name: 'curd', foods: [{ foodName: 'Curd', rawGrams: 150 }] },
};

/** Below this many grams of protein per 100 kcal a meal gets dal or curd too. It does not change the daily targets. */
export const SECOND_SIDE_BELOW_PROTEIN = 3;
/** From this many raw grams of dal or beans the dish is a dal dish, so curd goes better with it than more dal. */
const PULSE_DISH_GRAMS = 10;

/** The wanted side first, then what is used when the user cannot eat it. */
const CHOICES: Record<'bhakri' | 'poli' | 'roti' | 'rice', MealSideId[]> = {
  bhakri: ['bhakri', 'rice', 'roti'],
  poli: ['poli', 'bhakri', 'rice'],
  roti: ['roti', 'bhakri', 'rice'],
  rice: ['rice', 'bhakri', 'roti'],
};

const round1 = (n: number) => Math.round(n * 10) / 10;

/** "Pithla (Besan curry)" is "Pithla" in the name of a meal. */
function shortName(name: string): string {
  // Plain string steps: a regex for this gets very slow on a long odd name.
  const text = name.trimEnd();
  if (!text.endsWith(')')) return name;
  const open = text.indexOf('(', text.lastIndexOf(')', text.length - 2) + 1);
  return open === -1 ? name : text.slice(0, open).trimEnd();
}

/** "Pithla with 3 jowar bhakri and dal": the name for this portion. A recipe without sides keeps its own name. */
export function mealName(recipe: PlannerRecipe, portion: number): string {
  if (!recipe.plain || !recipe.sideParts) return recipe.name;
  const sides = recipe.sideParts.map((s) => (s.pieces ? `${Math.max(1, Math.round(s.pieces * portion))} ${s.name}` : s.name));
  return `${shortName(recipe.plain.name)} with ${sides.join(' and ')}`;
}

/** The dish and these sides as one recipe. It keeps the id of the dish, so repeats, likes and history work as before. */
export function composeMeal(dish: PlannerRecipe, sides: readonly MealSide[], foods: FoodLookup): PlannerRecipe {
  if (sides.length === 0) return dish;
  const grams = new Map<string, number>();
  for (const { foodId, rawGrams } of [dish, ...sides].flatMap((part) => part.ingredients)) grams.set(foodId, (grams.get(foodId) ?? 0) + rawGrams);
  const add = (pick: (n: PlannerRecipe['nutrition']) => number) => [dish, ...sides].reduce((sum, part) => sum + pick(part.nutrition), 0);
  const meal: PlannerRecipe = {
    ...dish,
    ingredients: [...grams].map(([foodId, rawGrams]) => ({ foodId, rawGrams })),
    nutrition: { kcal: Math.round(add((n) => n.kcal)), protein: round1(add((n) => n.protein)), carbs: round1(add((n) => n.carbs)), fat: round1(add((n) => n.fat)), fibre: round1(add((n) => n.fibre)) },
    dietType: [dish, ...sides].reduce((most, part) => (DIET_TYPE_RANK[part.dietType] > DIET_TYPE_RANK[most] ? part.dietType : most), dish.dietType),
    jainSafe: dish.jainSafe && sides.every((s) => s.jainSafe) && !mixesCurdAndPulse([...grams.keys()].flatMap((id) => foods[id] ?? [])),
    allergens: [...new Set([...dish.allergens, ...sides.flatMap((s) => s.allergens)])].sort(),
    costPerServing: Math.round((dish.costPerServing + sides.reduce((sum, s) => sum + s.costPerServing, 0)) * 100) / 100,
    serving: { unit: 'plate', quantity: 1 },
    sides: sides.map((s) => s.id),
    sideParts: [...sides],
    plain: dish,
  };
  return { ...meal, name: mealName(meal, 1) };
}

/**
 * The dish as a full meal for this user. A dish without `mainSide` (khichdi, poha, snacks) stays as it is.
 * - The side of the dish, or another one when an allergy, the diet or "I avoid" does not allow it (bhakri for roti).
 * - Dal or curd as a second side when the meal is low in protein: curd with a dal dish, dal with the others.
 * - A dish that is also a breakfast (anda bhurji) comes with bread only: never dal or curd. If only rice fits the user, it is
 *   for lunch and dinner.
 */
export function pairMeal(dish: PlannerRecipe, mealSides: readonly MealSide[], profile: PlannerProfile, foods: FoodLookup): PlannerRecipe {
  if (!dish.mainSide) return dish;
  const byId = new Map(mealSides.map((s) => [s.id, s]));
  const foodsOf = (part: { ingredients: { foodId: string }[] }) => part.ingredients.flatMap((i) => foods[i.foodId] ?? []);
  const allowed = (id: MealSideId) => {
    const side = byId.get(id);
    if (!side || !sideFits({ ...side, foodIds: side.ingredients.map((i) => i.foodId) }, profile)) return [];
    // Jain: no curd next to dal, besan or beans.
    if (profile.dietType === 'jain' && mixesCurdAndPulse([...foodsOf(dish), ...foodsOf(side)])) return [];
    return [side];
  };
  const wanted = CHOICES[dish.mainSide];
  // Nothing fits: the meal keeps the side it should have, and the planner's own rules then refuse it.
  const main = wanted.flatMap(allowed)[0] ?? byId.get(wanted[0]!);
  if (!main) return dish;
  const meal = composeMeal(dish, [main], foods);
  if (dish.mealTypes.includes('breakfast')) return main.id === 'rice' ? { ...meal, mealTypes: dish.mealTypes.filter((slot) => slot !== 'breakfast') } : meal;
  if ((meal.nutrition.protein / Math.max(1, meal.nutrition.kcal)) * 100 >= SECOND_SIDE_BELOW_PROTEIN) return meal;

  const pulses = dish.ingredients.reduce((sum, i) => sum + (foods[i.foodId] && isPulseFood(foods[i.foodId]!) ? i.rawGrams : 0), 0);
  const order: MealSideId[] = pulses >= PULSE_DISH_GRAMS && !foodsOf(dish).some(isCurdFood) ? ['curd', 'dal'] : ['dal', 'curd'];
  const second = order.flatMap(allowed)[0];
  return second ? composeMeal(dish, [main, second], foods) : meal;
}

/**
 * The recipe of a planned meal with the sides that were SAVED with it. They can differ from what the user would get now,
 * for example after a new allergy. A meal without saved sides (an older plan, an added dish) is the dish alone.
 * undefined: the dish or a side is not there any more.
 */
export function recipeOfMeal(
  meal: { recipeId: string | null; sides?: readonly MealSideId[] },
  context: { recipes: readonly PlannerRecipe[]; mealSides?: readonly MealSide[]; foods: FoodLookup },
): PlannerRecipe | undefined {
  const found = context.recipes.find((r) => r.id === meal.recipeId);
  const ids = meal.sides ?? [];
  if (!found || (found.sides ?? []).join() === ids.join()) return found;
  const sides = ids.flatMap((id) => context.mealSides?.find((s) => s.id === id) ?? []);
  return sides.length === ids.length ? composeMeal(found.plain ?? found, sides, context.foods) : undefined;
}

type Version = Pick<PlannerRecipe, 'id' | 'sameDish' | 'fromSource'>;
/** The same dish in our list and from a source, such as "Rajma Chawal" and "Rajma". One week never has both. */
export const isOtherVersion = (a: Version, b: Version): boolean =>
  a.id !== b.id && a.sameDish !== undefined && a.sameDish === b.sameDish && Boolean(a.fromSource) !== Boolean(b.fromSource);
