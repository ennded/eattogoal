import { foodAllergens, type Allergen, type LeaveOutId } from '@eat2goal/shared';
import { FoodModel } from '../../models/Food.js';
import { ProfileModel } from '../../models/Profile.js';
import { RecipeModel } from '../../models/Recipe.js';
import { plainSeasonings, toFoodSource } from '../../routes/admin/recipeComputation.js';
import { withCurrentSafety } from './recipeSafety.js';

export interface AllergyNote {
  /** Make the dish without these. */
  leaveOut?: LeaveOutId[];
  /** The user's allergens that the dish has, or may have, and that cannot be left out. */
  allergyAlert?: Allergen[];
}

/**
 * What a user has to know about the dishes and side foods of a plan. Worked out from the allergies as they are NOW, so
 * it is also right for a plan that was made before an allergy was added. Keys are recipe ids and food ids.
 */
export async function loadAllergyNotes(userId: string, plans: { days: { meals: { recipeId?: unknown; foodId?: unknown }[] }[] }[]): Promise<Map<string, AllergyNote>> {
  const notes = new Map<string, AllergyNote>();
  const profile = await ProfileModel.findOne({ userId }, { allergens: 1 }).lean();
  const allergies = (profile?.allergens ?? []) as Allergen[];
  if (allergies.length === 0) return notes;

  const meals = plans.flatMap((p) => p.days.flatMap((d) => d.meals));
  const idsOf = (key: 'recipeId' | 'foodId') => [...new Set(meals.flatMap((m) => (m[key] ? [String(m[key])] : [])))];
  const recipes = await RecipeModel.find({ _id: { $in: idsOf('recipeId') } }).lean();
  const sideIds = idsOf('foodId');
  const foods = await FoodModel.find({ _id: { $in: [...sideIds, ...recipes.flatMap((r) => r.ingredients.map((i) => i.foodId))] } }).lean();
  const sources = Object.fromEntries(foods.map((f) => [f._id.toString(), toFoodSource(f)]));

  const add = (id: string, leaveOut: LeaveOutId[], allergens: readonly Allergen[]) => {
    const alert = allergies.filter((a) => allergens.includes(a));
    if (leaveOut.length > 0 || alert.length > 0) notes.set(id, { ...(leaveOut.length > 0 ? { leaveOut } : {}), ...(alert.length > 0 ? { allergyAlert: alert } : {}) });
  };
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
    add(recipe._id.toString(), safe.leaveOut ?? [], safe.allergens);
  }
  for (const id of sideIds) if (sources[id]) add(id, [], foodAllergens(sources[id]));
  return notes;
}
