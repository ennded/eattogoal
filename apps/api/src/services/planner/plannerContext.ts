import {
  CALORIE_FLOOR,
  DISLIKE_COOLDOWN_DAYS,
  shownFoodName,
  isTooLightToLose,
  juiceGrams,
  pairMeal,
  type AddOnCard,
  type Allergen,
  type FoodLookup,
  type MainGoalCard,
  type PlanContext,
  type PlannerProfile,
  type PlannerRecipe,
  type RecipeSeasonings,
  type RecipeStyle,
  type Region,
  type Sex,
  type UserDietType,
} from '@eat2goal/shared';
import { FoodModel } from '../../models/Food.js';
import { MealHistoryModel } from '../../models/MealHistory.js';
import { MealPlanModel } from '../../models/MealPlan.js';
import { PortionMeasureModel } from '../../models/PortionMeasure.js';
import type { IProfile } from '../../models/Profile.js';
import { RecipeModel } from '../../models/Recipe.js';
import { RecipeFeedbackModel } from '../../models/RecipeFeedback.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { plainSeasonings, toFoodSource } from '../../routes/admin/recipeComputation.js';
import { avoidedFoodIds, loadOwnDishes, toPlannerDish } from '../ownDishes/ownDishStore.js';
import { readProfile } from '../profile/profileStore.js';
import { addDays, daysBetween, indiaToday, toIndiaClock } from './planDates.js';
import { MEAL_SIDE_FOOD_NAMES, loadMealSides } from './mealSides.js';
import { withCurrentSafety } from './recipeSafety.js';
import { SIDE_FOOD_NAMES, loadProteinSides } from './proteinSides.js';

const RECENT_DAYS = 14;

export function notEligibleError(): ApiError {
  return new ApiError(403, 'NOT_ELIGIBLE', 'Not eligible for a meal plan. Please consult a doctor.');
}

/** Throws the doctor message, or a clear error when something is missing. */
export function assertEligible(profile: IProfile): void {
  if (profile.healthEligible === false) throw notEligibleError();
  if (profile.healthEligible !== true) throw new ApiError(400, 'HEALTH_CHECK_REQUIRED', 'Complete the health check first.');
  if (!profile.aboutYouComplete || !profile.sex || !profile.dietType || !profile.weeklyBudgetInr || !profile.householdSize) {
    throw new ApiError(400, 'ABOUT_YOU_INCOMPLETE', 'Complete the About you flow first.');
  }
  if (!profile.targets) throw new ApiError(400, 'TARGETS_NOT_COMPUTED', 'Targets not yet computed. Complete all steps.');
}

/** The profile of a user who may have a plan. */
export async function loadEligibleProfile(userId: string): Promise<IProfile> {
  const profile = await readProfile(userId);
  if (!profile) throw new ApiError(404, 'NOT_FOUND', 'Profile not found');
  assertEligible(profile);
  return profile;
}

/** Goal "lose weight" below BMI 18.5. */
export const isWeightLossPaused = (profile: Pick<IProfile, 'mainGoal' | 'weightKg' | 'heightCm'>): boolean =>
  isTooLightToLose(profile.mainGoal as MainGoalCard, profile.weightKg, profile.heightCm);

/** No new weight-loss plan is made or approved while the weight is low. The goal stays until the user changes it. */
export function assertWeightLossIsSafe(profile: IProfile): void {
  if (isWeightLossPaused(profile)) {
    throw new ApiError(409, 'WEIGHT_LOSS_PAUSED', 'Your weight is already on the low side, so we paused weight-loss plans. Choose "Eat healthy", or talk to a doctor.');
  }
}

/** Reads the newest feedback of each recipe: an older one no longer counts. */
async function loadFeedback(userId: string) {
  const rows = await RecipeFeedbackModel.find({ userId }).sort({ createdAt: -1, _id: -1 }).lean();
  const likedRecipeIds: string[] = [];
  const neverRecipeIds: string[] = [];
  const dislikes: { recipeId: string; dislikedAt: Date }[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const recipeId = row.recipeId.toString();
    if (seen.has(recipeId)) continue;
    seen.add(recipeId);
    if (row.rating === 'like') likedRecipeIds.push(recipeId);
    else if (row.rating === 'never') neverRecipeIds.push(recipeId);
    else dislikes.push({ recipeId, dislikedAt: toIndiaClock(row.createdAt) }); // same clock as `now` below
  }
  return { likedRecipeIds, neverRecipeIds, dislikes };
}

type LoadedRecipe = PlannerRecipe & { seasonings: RecipeSeasonings; steps: string[]; onlyIfPickedName?: string };

/** Approved recipes only, as plain planner data. */
export async function loadRecipes(): Promise<LoadedRecipe[]> {
  const docs = await RecipeModel.find({ status: 'approved' }).sort({ _id: 1 }).lean();
  const measures = await PortionMeasureModel.find({ _id: { $in: docs.map((d) => d.servingMeasure.portionMeasureId) } }).lean();
  // Measures are named "1 katori": the planner wants the unit without the number.
  const unitById = new Map(measures.map((m) => [m._id.toString(), m.name.replace(/^1\s+/, '')]));
  return docs.map((doc) => {
    const unit = unitById.get(doc.servingMeasure.portionMeasureId.toString());
    return {
      id: doc._id.toString(),
      name: doc.name,
      ingredients: doc.ingredients.map((i) => ({ foodId: i.foodId.toString(), rawGrams: i.rawGrams })),
      mealTypes: doc.mealTypes,
      regions: doc.regions,
      styles: doc.styles,
      tags: doc.tags,
      status: doc.status,
      ...(doc.hidden ? { hidden: true } : {}),
      ...(doc.mainSide ? { mainSide: doc.mainSide } : {}),
      ...(doc.sameDish ? { sameDish: doc.sameDish } : {}),
      ...(doc.source ? { fromSource: true } : {}),
      ...(doc.onlyIfPicked ? { onlyIfPickedName: doc.onlyIfPicked } : {}),
      dietType: doc.computed.dietType,
      jainSafe: doc.computed.jainSafe,
      allergens: doc.computed.allergens,
      costPerServing: doc.computed.costPerServing,
      ...(unit ? { serving: { unit, quantity: doc.servingMeasure.quantity } } : {}),
      nutrition: doc.computed.nutrition,
      seasonings: plainSeasonings(doc.seasonings),
      steps: doc.steps ?? [],
    };
  });
}

/**
 * Who may get a dish: juice only when the user chooses it, and an `onlyIfPicked` dish only in the plans of a user who picked its
 * food. When that food is not in the Food table nobody can pick it, so the planner never uses the dish.
 */
export function withPickRules<T extends PlannerRecipe & { onlyIfPickedName?: string }>({ onlyIfPickedName, ...recipe }: T, foods: FoodLookup, wantFoodIds: readonly string[]): Omit<T, 'onlyIfPickedName'> {
  const foodId = onlyIfPickedName && Object.keys(foods).find((id) => foods[id]!.name === onlyIfPickedName);
  const byHand = (onlyIfPickedName !== undefined && !(foodId && wantFoodIds.includes(foodId))) || (!recipe.isOwn && juiceGrams(recipe, foods) > 0);
  return { ...recipe, ...(foodId ? { onlyIfPicked: foodId } : {}), ...(byHand ? { byHandOnly: true } : {}) };
}

/**
 * Everything the planner needs, read from the database. Health answers are never read here.
 * `weekStart` is the first day of the plan: meals of an approved plan before that day count as eaten.
 */
export async function loadPlannerContext(profile: IProfile, now: Date, weekStart: Date): Promise<PlanContext> {
  const userId = profile.userId.toString();
  const today = indiaToday(now);

  // The user's own dishes are marked `isOwn`: only the user can put them in a meal.
  const [ours, own] = await Promise.all([loadRecipes(), loadOwnDishes(userId)]);
  const loaded = [...ours, ...own.map(toPlannerDish)];
  const ingredientIds = [...new Set(loaded.flatMap((r) => r.ingredients.map((i) => i.foodId)))];
  const [foodDocs, feedback, recentRows, eatenIds, recentPlans] = await Promise.all([
    FoodModel.find({ $or: [{ _id: { $in: ingredientIds } }, { name: { $in: [...SIDE_FOOD_NAMES, ...MEAL_SIDE_FOOD_NAMES] } }] }).sort({ _id: 1 }).lean(),
    loadFeedback(userId),
    MealHistoryModel.find({ userId, date: { $gte: addDays(weekStart, -RECENT_DAYS), $lt: weekStart } }).lean(),
    MealHistoryModel.distinct('recipeId', { userId, date: { $lt: weekStart } }),
    MealPlanModel.find({ userId, weekStart: { $gte: addDays(today, -DISLIKE_COOLDOWN_DAYS) } }).select('swappedAway').lean(),
  ]);

  const foodSources = foodDocs.map((doc) => ({
    id: doc._id.toString(),
    displayName: shownFoodName(doc),
    ...toFoodSource(doc),
    ediblePart: doc.ediblePart,
  }));
  const sourceById = Object.fromEntries(foodSources.map((f) => [f.id, f]));
  // A plain list: a Mongoose list cannot be copied to the planner's thread. The same goes for `addOns`.
  const allergens = [...(profile.allergens ?? [])] as Allergen[];
  const dishes = loaded.map((recipe) => withCurrentSafety(recipe, sourceById, allergens));
  const foods: FoodLookup = Object.fromEntries(foodSources.map((f) => [f.id, { name: f.name, displayName: f.displayName, category: f.category, ...(f.ediblePart ? { ediblePart: f.ediblePart } : {}), proteinPer100g: f.per100g.protein }]));

  // Dislikes typed in About you: an exact food name (or local name) counts as "I avoid". Other words have no effect.
  const plannerProfile: PlannerProfile = {
    dietType: profile.dietType as UserDietType,
    allergens,
    avoidFoodIds: avoidedFoodIds(profile, foodDocs),
    neverRecipeIds: feedback.neverRecipeIds,
    dislikes: feedback.dislikes,
    weeklyBudgetInr: profile.weeklyBudgetInr!,
    budgetByList: true,
    householdSize: profile.householdSize!,
    foodStyle: profile.foodStyle as RecipeStyle | undefined,
    region: profile.region as Region | undefined,
  };
  const mealSides = await loadMealSides(foodSources);
  const wantFoodIds = (profile.wantFoodIds ?? []).map(String);

  return {
    // A curry, dal or sabzi comes with its sides, chosen for this user.
    recipes: dishes.map((dish) => pairMeal(withPickRules(dish, foods, wantFoodIds), mealSides, plannerProfile, foods)),
    foods,
    sides: await loadProteinSides(foodSources),
    mealSides,
    profile: plannerProfile,
    targets: {
      calories: profile.targets!.calories,
      protein: profile.targets!.protein,
      fat: profile.targets!.fat,
      carbs: profile.targets!.carbs,
    },
    calorieFloor: CALORIE_FLOOR[profile.sex as Sex],
    weightKg: profile.weightKg,
    mainGoal: profile.mainGoal as MainGoalCard,
    addOns: [...profile.addOns] as AddOnCard[],
    now: toIndiaClock(now),
    likedRecipeIds: feedback.likedRecipeIds,
    skippedRecipeIds: [...new Set(recentPlans.flatMap((p) => p.swappedAway.map((s) => s.recipeId.toString())))],
    // Can be below 0 for a meal planned between today and weekStart: the planner counts from the plan day.
    recentMeals: recentRows.map((row) => ({ recipeId: row.recipeId.toString(), daysAgo: daysBetween(row.date, today) })),
    eatenRecipeIds: eatenIds.map(String),
    ...(wantFoodIds.length > 0 ? { wantFoodIds } : {}),
  };
}
