import { z } from 'zod';
import {
  activitySchema,
  addOnCardSchema,
  bodySchema,
  calorieChangeSchema,
  foodChoicesResponseSchema,
  goalSelectionSchema,
  logWeightRequestSchema,
  saveBodyRequestSchema,
  saveFoodHabitsRequestSchema,
  weightLogResponseSchema,
  budgetSchema,
  consentsSchema,
  foodHabitsSchema,
  healthCheckSchema,
  mainGoalCardSchema,
  saveRegionRequestSchema,
  type Activity,
  type FoodChoice,
  type GoalSelection,
  type SaveBodyRequest,
  type SaveFoodHabitsRequest,
  type WeightEntry,
  type Budget,
  type Consents,
  type FoodHabits,
  type HealthCheck,
  type RegionChoice,
  wantedFoodsResponseSchema,
  type WantedFood,
  type WantedFoodsRequest,
} from '@eat2goal/shared';
import { ApiError, apiRequest } from './api';
import { syncPendingGoals } from './goalsService';
import { useAuthStore } from '../stores/authStore';
import { useProfileDraftStore } from '../stores/profileDraftStore';

// The API answers with the whole profile. These are the fields the app reads.
// Answers are only ever kept in memory (see stores/profileDraftStore.ts), never on disk.
export const profileSchema = z.object({
  mainGoal: mainGoalCardSchema,
  addOns: z.array(addOnCardSchema),
  name: z.string().nullish(),
  age: z.number().nullish(),
  sex: bodySchema.shape.sex.nullish(),
  heightCm: z.number().nullish(),
  weightKg: z.number().nullish(),
  activityLevel: activitySchema.shape.activityLevel.nullish(),
  workoutDaysPerWeek: z.number().nullish(),
  dietType: foodHabitsSchema.shape.dietType.nullish(),
  allergens: z.array(z.string()).nullish(),
  dislikes: z.array(z.string()).nullish(),
  avoidFoodIds: z.array(z.string()).nullish(),
  wantFoodIds: z.array(z.string()).nullish(),
  foodStyle: foodHabitsSchema.shape.foodStyle.nullish(),
  region: foodHabitsSchema.shape.region.nullish(),
  weeklyBudgetInr: z.number().nullish(),
  householdSize: z.number().nullish(),
  treatMealsPerWeek: z.number().nullish(),
  // Only a yes/no flag from the server, never the answers themselves.
  healthEligible: z.boolean().nullish(),
  dataProcessingConsent: z.boolean().nullish(),
  aboutYouComplete: z.boolean().nullish(),
  /** The goal is "lose weight" and the weight is already low: no new weight-loss plans. */
  weightLossPaused: z.boolean().nullish(),
  /** Only in the answer to a save that calculated the calories again. */
  calorieChange: calorieChangeSchema.nullish(),
});
export type Profile = z.infer<typeof profileSchema>;

/** PUT /profile/body: all four fields at once (the API needs them together). Without a name the saved name stays. */
export function saveBody(body: SaveBodyRequest): Promise<Profile> {
  return apiRequest('/profile/body', profileSchema, { method: 'PUT', body: saveBodyRequestSchema.parse(body) });
}

/** PUT /profile/activity. */
export function saveActivity(activity: Activity): Promise<Profile> {
  return apiRequest('/profile/activity', profileSchema, { method: 'PUT', body: activitySchema.parse(activity) });
}

/** PUT /profile/food-habits. Without avoidFoodIds or wantFoodIds the saved list stays. */
export function saveFoodHabits(values: SaveFoodHabitsRequest): Promise<Profile> {
  return apiRequest('/profile/food-habits', profileSchema, { method: 'PUT', body: saveFoodHabitsRequestSchema.parse(values) });
}

/** PUT /profile/goals from Profile: answers with the whole profile. */
export function saveGoalChange(goals: GoalSelection): Promise<Profile> {
  return apiRequest('/profile/goals', profileSchema, { method: 'PUT', body: goalSelectionSchema.parse(goals) });
}

/** GET /profile/weights: one entry for each day, oldest first. */
export async function fetchWeights(): Promise<WeightEntry[]> {
  return (await apiRequest('/profile/weights', weightLogResponseSchema)).weights;
}

const savedWeightSchema = profileSchema.extend(weightLogResponseSchema.shape);
export type SavedWeight = z.infer<typeof savedWeightSchema>;

/** POST /profile/weights: today's weight. A second one today replaces the first. */
export function logWeight(weightKg: number): Promise<SavedWeight> {
  return apiRequest('/profile/weights', savedWeightSchema, { method: 'POST', body: logWeightRequestSchema.parse({ weightKg }) });
}

/** GET /foods?search=: foods for the "I avoid" list. */
export async function searchFoods(search: string): Promise<FoodChoice[]> {
  return (await apiRequest(`/foods?search=${encodeURIComponent(search)}`, foodChoicesResponseSchema)).foods;
}

/** GET /foods?ids=: the names of the foods on the list. */
export async function fetchFoodNames(ids: string[]): Promise<FoodChoice[]> {
  return ids.length === 0 ? [] : (await apiRequest(`/foods?ids=${ids.join(',')}`, foodChoicesResponseSchema)).foods;
}

/** POST /foods/wanted: foods for "Foods I want", with why one cannot be picked with these answers. */
export async function findWantedFoods(body: WantedFoodsRequest): Promise<WantedFood[]> {
  return (await apiRequest('/foods/wanted', wantedFoodsResponseSchema, { method: 'POST', body })).foods;
}

/** PUT /profile/region: only the region. The other food answers stay. */
export function saveRegion(region: RegionChoice): Promise<Profile> {
  return apiRequest('/profile/region', profileSchema, { method: 'PUT', body: saveRegionRequestSchema.parse({ region }) });
}

/** PUT /profile/budget. */
export function saveBudget(values: Budget): Promise<Profile> {
  return apiRequest('/profile/budget', profileSchema, { method: 'PUT', body: budgetSchema.parse(values) });
}

const healthResultSchema = z.object({ eligible: z.boolean(), doctorMessage: z.boolean() });
export type HealthResult = z.infer<typeof healthResultSchema>;

/** POST /profile/health-check. The answer is never written to the phone's storage. */
export function submitHealthCheck(answers: HealthCheck): Promise<HealthResult> {
  return apiRequest('/profile/health-check', healthResultSchema, {
    method: 'POST',
    body: healthCheckSchema.parse(answers),
  });
}

/** PUT /profile/consents. */
export function saveConsents(values: Consents): Promise<Profile> {
  return apiRequest('/profile/consents', profileSchema, { method: 'PUT', body: consentsSchema.parse(values) });
}

/** GET /profile. Returns null when the user has no profile yet (the API answers 404). */
export async function fetchProfile(): Promise<Profile | null> {
  try {
    return await apiRequest('/profile', profileSchema);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

export type Destination =
  | '/goals'
  | '/about-you/body'
  | '/about-you/activity'
  | '/about-you/food'
  | '/about-you/budget'
  | '/about-you/health-check'
  | '/about-you/doctor'
  | '/about-you/consents'
  | '/plan';

/** Where a signed-in user should be: the first missing step, then the doctor screen, then the Plan tab. */
export function destinationFor(profile: Profile | null): Destination {
  if (!profile) return '/goals';
  const bodyDone =
    profile.age != null && profile.sex != null && profile.heightCm != null && profile.weightKg != null;
  if (!bodyDone) return '/about-you/body';
  if (profile.activityLevel == null || profile.workoutDaysPerWeek == null) return '/about-you/activity';
  if (profile.dietType == null || profile.foodStyle == null || profile.region == null) return '/about-you/food';
  if (profile.weeklyBudgetInr == null || profile.householdSize == null || profile.treatMealsPerWeek == null) {
    return '/about-you/budget';
  }
  if (profile.healthEligible == null) return '/about-you/health-check';
  if (profile.healthEligible === false) return '/about-you/doctor';
  if (!profile.aboutYouComplete) return '/about-you/consents';
  return '/plan';
}

/**
 * Used on Home: sends goals that are still waiting on the phone, then asks the server what is saved.
 * Resumes About you from the server's data, so the phone never stores a copy of the answers. The saved answers fill
 * the earlier steps (in memory), so going back after a restart does not show empty screens.
 */
export async function resolveDestination(): Promise<Destination> {
  const userId = useAuthStore.getState().user?.id;
  await syncPendingGoals();
  const profile = await fetchProfile();
  const destination = destinationFor(profile);
  // Not when About you is finished, and never for someone else who logged in while this was loading.
  if (profile && destination !== '/plan' && userId === useAuthStore.getState().user?.id) {
    useProfileDraftStore.getState().fillFromServer(savedAnswers(profile));
  }
  return destination;
}

function savedAnswers(p: Profile) {
  const keep = <T>(value: T | null | undefined): T | undefined => value ?? undefined;
  return {
    goals: { mainGoal: p.mainGoal, addOns: p.addOns },
    body: { age: keep(p.age), sex: keep(p.sex), heightCm: keep(p.heightCm), weightKg: keep(p.weightKg) },
    activity: { activityLevel: keep(p.activityLevel), workoutDaysPerWeek: keep(p.workoutDaysPerWeek) },
    food: {
      dietType: keep(p.dietType),
      allergens: keep(p.allergens) as FoodHabits['allergens'] | undefined,
      foodStyle: keep(p.foodStyle),
      region: keep(p.region),
    },
    budget: {
      weeklyBudgetInr: keep(p.weeklyBudgetInr),
      householdSize: keep(p.householdSize),
      treatMealsPerWeek: keep(p.treatMealsPerWeek),
    },
  };
}
