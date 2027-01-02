import {
  DIET_TYPE_RANK,
  foodAllergens,
  isJainExcludedFood,
  noDishReason,
  pairMeal,
  shownFoodName,
  type Allergen,
  type FoodLookup,
  type PlannerProfile,
  type UserDietType,
  type WantedFood,
} from '@eat2goal/shared';
import { ApiError } from '../../middleware/errorHandler.js';
import { FoodModel } from '../../models/Food.js';
import { avoidedFoodIds } from '../ownDishes/ownDishStore.js';
import { toFoodSource } from '../../routes/admin/recipeComputation.js';
import { loadMealSides } from '../planner/mealSides.js';
import { loadRecipes, withPickRules } from '../planner/plannerContext.js';
import { withCurrentSafety } from '../planner/recipeSafety.js';

// "Foods I want": which foods this user can pick. The plan checks every dish again when it is made.

export interface FoodAnswers {
  dietType: UserDietType;
  allergens: readonly Allergen[];
  avoidFoodIds: readonly string[];
  dislikes: readonly string[];
}
type Blocked = NonNullable<WantedFood['blocked']>;

/** Food id -> the name the user sees. */
export async function loadFoodNames(ids: readonly string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const foods = await FoodModel.find({ _id: { $in: ids } }).select('name displayName certifiedGlutenFree').lean();
  return new Map(foods.map((f) => [f._id.toString(), shownFoodName(f)]));
}

/** Why each of these foods cannot be picked. A food that can be picked is not in the answer. */
export async function whyNotWanted(foodIds: readonly string[], answers: FoodAnswers): Promise<Map<string, Blocked>> {
  const blocked = new Map<string, Blocked>();
  const docs = await FoodModel.find().sort({ _id: 1 }).lean();
  const sources = docs.map((doc) => ({ id: doc._id.toString(), displayName: shownFoodName(doc), ...toFoodSource(doc) }));
  const byId = Object.fromEntries(sources.map((f) => [f.id, f]));
  const avoidFoodIds = avoidedFoodIds(answers, docs);
  const { dietType } = answers;
  const mostAnimal = DIET_TYPE_RANK[dietType === 'jain' ? 'veg' : dietType];

  const open: string[] = [];
  for (const id of foodIds.map((i) => i.toLowerCase())) {
    const food = byId[id];
    if (!food) continue;
    if (foodAllergens(food).some((a) => answers.allergens.includes(a))) blocked.set(id, 'allergen');
    else if (DIET_TYPE_RANK[food.dietType] > mostAnimal || (dietType === 'jain' && (!food.jainSafe || isJainExcludedFood(food.name)))) blocked.set(id, 'diet');
    else if (avoidFoodIds.includes(id)) blocked.set(id, 'avoided');
    else open.push(id);
  }
  if (open.length === 0) return blocked;

  const foods: FoodLookup = Object.fromEntries(sources.map((f) => [f.id, { name: f.name, category: f.category, proteinPer100g: f.per100g.protein }]));
  const allergens = [...answers.allergens];
  // Only the food rules count here: no budget and no dishes the user does not like.
  const profile: PlannerProfile = { dietType, allergens, avoidFoodIds, neverRecipeIds: [], dislikes: [], weeklyBudgetInr: 0, budgetByList: true, householdSize: 1 };
  const mealSides = await loadMealSides(sources);
  const recipes = (await loadRecipes()).map((r) => pairMeal(withPickRules(withCurrentSafety(r, byId, allergens), foods, open), mealSides, profile, foods));
  for (const id of open) {
    const context = { recipes: recipes.filter((r) => r.onlyIfPicked === undefined || r.onlyIfPicked === id), profile, now: new Date() };
    if (noDishReason(id, context) !== null) blocked.set(id, 'no_dish');
  }
  return blocked;
}

const WHY: Record<Blocked, string> = {
  allergen: 'is not safe for your allergies',
  diet: 'does not fit your diet',
  avoided: 'is on your list of foods to avoid',
  no_dish: 'is in no dish that we can plan for you yet',
};

/** Throws when a food does not exist or cannot be picked. */
export async function assertWantedFoodsFit(ids: readonly string[], answers: FoodAnswers): Promise<void> {
  const names = await loadFoodNames(ids);
  if (names.size !== ids.length) throw new ApiError(400, 'UNKNOWN_FOOD', 'The list has a food that does not exist');
  const [first] = await whyNotWanted(ids, answers);
  if (first) throw new ApiError(400, 'FOOD_NOT_POSSIBLE', `${names.get(first[0])} ${WHY[first[1]]}.`);
}
