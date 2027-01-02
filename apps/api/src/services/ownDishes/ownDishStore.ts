import type { Types } from 'mongoose';
import { masalaToSeasonings, type Allergen, type DietType, type PlannerRecipe, type RecipeSeasonings } from '@eat2goal/shared';
import { MealPlanModel } from '../../models/MealPlan.js';
import { OwnDishModel, type OwnDishDocument } from '../../models/OwnDish.js';
import { RecipeModel, type RecipeDocument } from '../../models/Recipe.js';

// Every read of an own dish goes through here with the user's id, so nobody can see or use the dish of someone else.

export type SavedOwnDish = OwnDishDocument & { _id: Types.ObjectId };

/** Also the hidden ones: a saved plan may still have them. */
export const loadOwnDishes = (userId: string): Promise<SavedOwnDish[]> => OwnDishModel.find({ userId }).sort({ _id: 1 }).lean<SavedOwnDish[]>();

/** What the plan code needs to know about a dish: a recipe of ours, or an own dish. */
export type AnyDish = Pick<RecipeDocument, 'name' | 'ingredients' | 'computed' | 'seasonings' | 'steps'> & { _id: Types.ObjectId };

const asDish = (own: SavedOwnDish): AnyDish => ({
  _id: own._id,
  name: own.name,
  ingredients: own.ingredients,
  computed: own.computed,
  seasonings: masalaToSeasonings(own.masala),
  steps: [],
});

/** The recipes and this user's own dishes with these ids. */
export async function findDishes(ids: readonly string[], userId: string): Promise<AnyDish[]> {
  const [recipes, own] = await Promise.all([
    RecipeModel.find({ _id: { $in: ids } }).lean(),
    OwnDishModel.find({ _id: { $in: ids }, userId }).lean<SavedOwnDish[]>(),
  ]);
  return [...recipes, ...own.map(asDish)];
}

/** One own dish, as a recipe. An older version can be opened, but not edited. null: not there, or of another user. */
async function findOwnAsRecipe(id: string, userId: string): Promise<(RecipeDocument & { _id: Types.ObjectId; own: { canEdit: boolean } }) | null> {
  const own = await OwnDishModel.findOne({ _id: id, userId }).lean<SavedOwnDish>();
  if (!own) return null;
  return {
    ...asDish(own),
    mealTypes: own.mealTypes,
    regions: [],
    styles: [],
    tags: [],
    servingMeasure: { portionMeasureId: own._id, quantity: 1 },
    status: 'approved',
    cookMinutes: null,
    steps: [],
    own: { canEdit: !own.hidden },
  };
}

/** What this user may open or copy: an approved recipe, a retired one in one of their plans, or an own dish. Never a draft. */
export async function findVisibleRecipe(id: string, userId: string): Promise<(RecipeDocument & { _id: Types.ObjectId; own?: { canEdit: boolean } }) | null> {
  const own = await findOwnAsRecipe(id, userId);
  if (own) return own;
  const recipe = await RecipeModel.findById(id).lean();
  if (recipe?.status === 'approved') return recipe;
  return recipe?.status === 'retired' && (await MealPlanModel.exists({ userId, 'days.meals.recipeId': recipe._id })) ? recipe : null;
}

/** For the planner: marked as own, so it is only there when the user chooses it. */
export function toPlannerDish(own: SavedOwnDish): PlannerRecipe & { seasonings: RecipeSeasonings; steps: string[] } {
  return {
    id: own._id.toString(),
    name: own.name,
    isOwn: true,
    ...(own.hidden ? { hidden: true } : {}),
    ingredients: own.ingredients.map((i) => ({ foodId: i.foodId.toString(), rawGrams: i.rawGrams })),
    mealTypes: own.mealTypes,
    regions: [],
    styles: [],
    tags: [],
    status: 'approved',
    dietType: own.computed.dietType as DietType,
    jainSafe: own.computed.jainSafe,
    allergens: [...own.computed.allergens] as Allergen[],
    costPerServing: own.computed.costPerServing,
    serving: { unit: 'serving', quantity: 1 },
    nutrition: { ...own.computed.nutrition },
    seasonings: masalaToSeasonings(own.masala),
    steps: [],
  };
}

/** Removes edited and deleted dishes that no plan of this user has. Undo and the day kept from an older plan count too. */
export async function removeUnusedDishes(userId: string): Promise<void> {
  for (const { _id } of await OwnDishModel.find({ userId, hidden: true }).select('_id').lean()) {
    const inPlan = await MealPlanModel.exists({
      userId,
      $or: [{ 'days.meals.recipeId': _id }, { 'keptDay.meals.recipeId': _id }, { 'lastChange.day.meals.recipeId': _id }],
    });
    if (!inPlan) await OwnDishModel.deleteOne({ _id, userId, hidden: true });
  }
}

/** Foods typed as a dislike count as "I avoid", next to the list itself. */
export function avoidedFoodIds(
  profile: { avoidFoodIds?: readonly { toString(): string }[]; dislikes?: readonly string[] },
  foods: readonly { _id: { toString(): string }; name: string; localNames?: readonly string[] }[],
): string[] {
  const typed = new Set((profile.dislikes ?? []).map((text) => text.trim().toLowerCase()));
  const typedIds = foods.filter((doc) => [doc.name, ...(doc.localNames ?? [])].some((name) => typed.has(name.trim().toLowerCase()))).map((doc) => doc._id.toString());
  return [...new Set([...(profile.avoidFoodIds ?? []).map((id) => id.toString()), ...typedIds])];
}

