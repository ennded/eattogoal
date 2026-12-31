import { DIET_TYPE_RANK, MEAL_SIDES, allergensFromName, dietFits, foodAllergens, mixesCurdAndPulse, type Allergen, type DietType, type LeaveOutId, type MealSideId, type UserDietType } from '@eat2goal/shared';
import { FoodModel } from '../../models/Food.js';
import { ProfileModel } from '../../models/Profile.js';
import { RecipeModel } from '../../models/Recipe.js';
import { plainSeasonings, toFoodSource } from '../../routes/admin/recipeComputation.js';
import { MEAL_SIDE_FOOD_NAMES, loadMealSides } from './mealSides.js';
import { loadProteinSides } from './proteinSides.js';
import { withCurrentSafety } from './recipeSafety.js';

type NotedMeal = { recipeId?: unknown; foodId?: unknown; sides?: readonly MealSideId[] };
/** Where the note of a meal is in the map: the dish with the sides it was planned with. */
export const noteKey = ({ recipeId, foodId, sides }: NotedMeal): string => [String(recipeId ?? foodId ?? ''), ...(sides ?? [])].join('+');

export interface AllergyNote {
  /** Make the dish without these. */
  leaveOut?: LeaveOutId[];
  /** The user's allergens that the dish has, or may have, and that cannot be left out. */
  allergyAlert?: Allergen[];
  /** The user's diet type, when the dish does not fit it. */
  dietAlert?: UserDietType;
}

/**
 * What a user has to know about the dishes and side foods of a plan. Worked out from the allergies, the diet type and the
 * dishes as they are NOW, so it is also right for a plan that was made before one of them changed. Read a note
 * with `noteKey`.
 */
export async function loadAllergyNotes(userId: string, plans: { days: { meals: NotedMeal[] }[] }[]): Promise<Map<string, AllergyNote>> {
  const notes = new Map<string, AllergyNote>();
  const profile = await ProfileModel.findOne({ userId }, { allergens: 1, dietType: 1 }).lean();
  const allergies = (profile?.allergens ?? []) as Allergen[];
  const dietType = profile?.dietType as UserDietType | undefined;
  if (allergies.length === 0 && !dietType) return notes;

  const meals = plans.flatMap((p) => p.days.flatMap((d) => d.meals));
  const idsOf = (key: 'recipeId' | 'foodId') => [...new Set(meals.flatMap((m) => (m[key] ? [String(m[key])] : [])))];
  const recipes = await RecipeModel.find({ _id: { $in: idsOf('recipeId') } }).lean();
  const sideIds = idsOf('foodId');
  const withSides = meals.filter((m) => m.recipeId && m.sides?.length);
  const foods = await FoodModel.find({
    $or: [{ _id: { $in: [...sideIds, ...recipes.flatMap((r) => r.ingredients.map((i) => i.foodId))] } }, ...(withSides.length > 0 ? [{ name: { $in: MEAL_SIDE_FOOD_NAMES } }] : [])],
  }).lean();
  const sources = Object.fromEntries(foods.map((f) => [f._id.toString(), toFoodSource(f)]));

  const add = (id: string, leaveOut: LeaveOutId[], allergens: readonly Allergen[], diet: { dietType: DietType; jainSafe: boolean }) => {
    const alert = allergies.filter((a) => allergens.includes(a));
    const note: AllergyNote = {
      ...(leaveOut.length > 0 ? { leaveOut } : {}),
      ...(alert.length > 0 ? { allergyAlert: alert } : {}),
      ...(dietType && !dietFits(diet, { dietType }) ? { dietAlert: dietType } : {}),
    };
    if (Object.keys(note).length > 0) notes.set(id, note);
  };
  const mealSides = withSides.length > 0 ? await loadMealSides(foods.map((f) => ({ id: f._id.toString(), ...sources[f._id.toString()]! }))) : [];
  for (const recipe of recipes) {
    const safe = withCurrentSafety(
      {
        ingredients: recipe.ingredients.map((i) => ({ foodId: i.foodId.toString(), rawGrams: i.rawGrams })),
        allergens: recipe.computed.allergens,
        jainSafe: recipe.computed.jainSafe,
        seasonings: plainSeasonings(recipe.seasonings),
        steps: recipe.steps ?? [],
      },
      sources,
      allergies,
    );
    add(recipe._id.toString(), safe.leaveOut ?? [], safe.allergens, { dietType: recipe.computed.dietType, jainSafe: safe.jainSafe });
    const sets = new Map(withSides.filter((m) => String(m.recipeId) === recipe._id.toString()).map((m) => [noteKey(m), m.sides!]));
    for (const [key, ids] of sets) {
      const parts = mealSides.filter((s) => ids.includes(s.id));
      // A side whose food is not in the list any more still warns, from the names of its foods.
      const missing = ids.filter((id) => !parts.some((s) => s.id === id)).flatMap((id) => MEAL_SIDES[id].foods.flatMap((f) => allergensFromName(f.foodName)));
      const used = [...recipe.ingredients.map((i) => i.foodId.toString()), ...parts.flatMap((s) => s.ingredients.map((i) => i.foodId))].flatMap((id) => sources[id] ?? []);
      add(key, safe.leaveOut ?? [], [...safe.allergens, ...parts.flatMap((s) => s.allergens), ...missing], {
        dietType: parts.reduce((most, s) => (DIET_TYPE_RANK[s.dietType] > DIET_TYPE_RANK[most] ? s.dietType : most), recipe.computed.dietType),
        jainSafe: safe.jainSafe && parts.every((s) => s.jainSafe) && !mixesCurdAndPulse(used),
      });
    }
  }
  // The planner's own rules for sides: eggs and dairy keep their diet type even if the Food row is wrong.
  const sides = new Map((await loadProteinSides(sideIds.flatMap((id) => (sources[id] ? [{ id, ...sources[id] }] : [])))).map((s) => [s.id, s]));
  for (const id of sideIds) if (sources[id]) add(id, [], foodAllergens(sources[id]), sides.get(id) ?? sources[id]);
  return notes;
}
