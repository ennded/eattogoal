export { healthResponseSchema } from './health/schema.js';
export type { HealthResponse } from './health/schema.js';

export { publicConfigSchema } from './config/schema.js';
export type { PublicConfig } from './config/schema.js';

export {
  mainGoalCardSchema,
  addOnCardSchema,
  goalSafetySchema,
  goalSelectionSchema,
  customGoalResultSchema,
  saveGoalsRequestSchema,
} from './goals/schema.js';
export type {
  MainGoalCard,
  AddOnCard,
  GoalSafety,
  GoalSelection,
  CustomGoalResult,
  SaveGoalsRequest,
} from './goals/schema.js';

export {
  userRoleSchema,
  userSchema,
  otpSendRequestSchema,
  otpVerifyRequestSchema,
  googleAuthRequestSchema,
  authResponseSchema,
} from './auth/schema.js';
export type {
  UserRole,
  User,
  OtpSendRequest,
  OtpVerifyRequest,
  GoogleAuthRequest,
  AuthResponse,
} from './auth/schema.js';

export {
  DELETED_DATA,
  KEPT_DATA,
  DELETION_IS_PERMANENT,
  deletionChallengeSchema,
  deletionCodeSchema,
  deletionRetrySchema,
  deletionInfoSchema,
  deletionResultSchema,
} from './account/schema.js';
export type { DeletionChallenge, DeletionInfo, DeletionResult } from './account/schema.js';

export {
  OWNER_NAME,
  CONTACT_EMAIL,
  LEGAL_UPDATED,
  LEGAL_PATHS,
  CONSENT_TEXT,
  NEVER_SOLD_TEXT,
  BODY_DATA_NOTE,
  PHONE_NUMBER_NOTE,
  isOwnerNameMissing,
} from './legal/legal.js';
export type { LegalPage } from './legal/legal.js';

export { objectIdString } from './schemas/ids.js';

export {
  dietTypeSchema,
  userDietTypeSchema,
  DIET_TYPE_RANK,
  foodCategorySchema,
  allergenSchema,
  mealTypeSchema,
  regionSchema,
  regionChoiceSchema,
  recipeStyleSchema,
  recipeStatusSchema,
  mainSideSchema,
  mealSideSchema,
} from './schemas/enums.js';
export type {
  MainSideId,
  MealSideId,
  DietType,
  UserDietType,
  FoodCategory,
  Allergen,
  MealType,
  Region,
  RegionChoice,
  RecipeStyle,
  RecipeStatus,
} from './schemas/enums.js';

export { SEASONING_ALLERGENS, SEASONINGS_WITH_ONION_OR_GARLIC, seasoningIdSchema, recipeSeasoningSchema, recipeSeasoningsSchema } from './schemas/seasonings.js';
export type { SeasoningId, RecipeSeasoning, RecipeSeasonings } from './schemas/seasonings.js';

export { per100gSchema, foodInputSchema, foodUpdateSchema, foodSchema, shownFoodName } from './schemas/food.js';
export type { Per100g, FoodInput, FoodUpdate, Food } from './schemas/food.js';

export {
  portionMeasureInputSchema,
  portionMeasureUpdateSchema,
  portionMeasureSchema,
} from './schemas/portionMeasure.js';
export type {
  PortionMeasureInput,
  PortionMeasureUpdate,
  PortionMeasure,
} from './schemas/portionMeasure.js';

export {
  recipeIngredientSchema,
  servingMeasureSchema,
  nutritionPerServingSchema,
  recipeComputedSchema,
  recipeInputSchema,
  recipeSourceSchema,
  recipeUpdateSchema,
  recipeStepsSchema,
  cookMinutesSchema,
  MAX_RECIPE_STEPS,
  MAX_RECIPE_STEP_LENGTH,
  recipeSchema,
} from './schemas/recipe.js';
export type {
  RecipeIngredient,
  ServingMeasure,
  NutritionPerServing,
  RecipeComputed,
  RecipeSource,
  RecipeInput,
  RecipeUpdate,
  Recipe,
} from './schemas/recipe.js';

export {
  MAX_PACK_GRAMS,
  MAX_PACK_PRICE_INR,
  MAX_PRICE_PER_100G,
  MAX_PACKS,
  packUnitSchema,
  packSizeSchema,
  priceSourceSchema,
  pricePackInputSchema,
  savePriceRequestSchema,
  priceStatusSchema,
  priceRowSchema,
  priceListResponseSchema,
  groceryItemInputSchema,
  groceryItemUpdateSchema,
  groceryItemSchema,
} from './schemas/groceryItem.js';
export type {
  PackSize,
  PackUnit,
  PriceSource,
  PricePackInput,
  SavePriceRequest,
  PriceStatus,
  PriceRow,
  PriceListResponse,
  GroceryItemInput,
  GroceryItemUpdate,
  GroceryItem,
} from './schemas/groceryItem.js';

export {
  appProductPlatformSchema,
  appProductInputSchema,
  appProductUpdateSchema,
  appProductSchema,
} from './schemas/appProduct.js';
export type {
  AppProductPlatform,
  AppProductInput,
  AppProductUpdate,
  AppProduct,
} from './schemas/appProduct.js';

export { computeRecipeNutrition } from './nutrition/computeRecipeNutrition.js';
export { rawToCookedGrams, cookedToRawGrams } from './nutrition/yield.js';
export { gramsToMl, mlToGrams, GRAMS_PER_EGG } from './nutrition/units.js';
export { allergensFromName, foodAllergens, seasoningAllergens, HIDDEN_ALLERGENS } from './nutrition/allergens.js';
export { LEAVE_OUT, LEAVE_OUT_IDS, adaptForAllergies, leaveOutText, stepsWithout } from './nutrition/leaveOut.js';
export { leaveOutIdSchema } from './nutrition/leaveOut.js';
export type { AdaptedDish, LeaveOutId } from './nutrition/leaveOut.js';
export { isCurdFood, isPulseFood, mixesCurdAndPulse } from './nutrition/curdAndPulse.js';
export { isJainExcludedFood, jainExclusionFor, JAIN_EXCLUDED_FOODS } from './nutrition/jainGuard.js';
export type {
  ComputedRecipeNutrition,
  FoodNutritionSource,
  RecipeIngredientInput,
} from './nutrition/computeRecipeNutrition.js';

export {
  CALC_VERSION,
  BMR_SEX_CONSTANT,
  BMR_INDIAN_ADJUSTMENT_FACTOR,
  ACTIVITY_MULTIPLIER,
  GOAL_ADJUSTMENT_PERCENT,
  GOAL_ADJUSTMENT_CAP_KCAL,
  GOAL_CALORIE_ROUNDING,
  CALORIE_FLOOR,
  PROTEIN_G_PER_KG,
  PROTEIN_ADD_ON_G_PER_KG,
  PROTEIN_G_PER_KG_CAP,
  PROTEIN_G_PER_KG_FLOOR,
  PROTEIN_BMI_CAP,
  FAT_PERCENT_OF_CALORIES,
  KCAL_PER_GRAM,
  MEAL_SPLIT_PERCENT,
  WORKOUT_DAY_CARB_BUMP_PERCENT,
  WEEKLY_PACE_KG,
  OFF_PACE_FRACTION,
  WEEKLY_ADJUSTMENT_KCAL,
  LARGE_WEEKLY_CHANGE_KG,
  CHECK_PLAN_CALORIE_TOLERANCE_PERCENT,
  CHECK_PLAN_PROTEIN_MIN_PERCENT,
  CHECK_PLAN_FAT_PERCENT_RANGE,
  CHECK_PLAN_MAX_WEEKLY_REPEATS,
} from './nutrition/constants.js';

export {
  sexSchema,
  activityLevelSchema,
  mainGoalSchema,
  proteinAddOnSchema,
  profileInputSchema,
  weighInSchema,
  macroTargetsSchema,
  calorieTargetSchema,
  nutritionTargetsSchema,
  dayTargetSchema,
  plannedDishSchema,
  plannedMealSchema,
  plannedDaySchema,
  weekPlanSchema,
  checkPlanTargetsSchema,
  checkPlanPrefsSchema,
  checkPlanResultSchema,
} from './nutrition/schema.js';
export type {
  Sex,
  ActivityLevel,
  MainGoal,
  ProteinAddOn,
  ProfileInput,
  WeighIn,
  MacroTargets,
  CalorieTarget,
  NutritionTargets,
  DayTarget,
  PlannedDish,
  PlannedMeal,
  PlannedDay,
  WeekPlan,
  CheckPlanTargets,
  CheckPlanPrefs,
  CheckPlanResult,
} from './nutrition/schema.js';

export { bmr } from './nutrition/bmr.js';
export { tdee } from './nutrition/tdee.js';
export { goalCalories } from './nutrition/goalCalories.js';
export { proteinTarget } from './nutrition/proteinTarget.js';
export { macroTargets } from './nutrition/macroTargets.js';
export {
  CALORIE_CHANGE_MAX_PERCENT,
  CALORIE_CHANGE_STEP,
  calorieRange,
  isInCalorieRange,
} from './nutrition/calorieRange.js';
export type { CalorieRange } from './nutrition/calorieRange.js';
export { mealSplit } from './nutrition/mealSplit.js';
export type { MealShare, MealSplit } from './nutrition/mealSplit.js';
export { workoutDayAdjust } from './nutrition/workoutDayAdjust.js';
export { weeklyAdjustment } from './nutrition/weeklyAdjustment.js';
export type { WeeklyAdjustmentResult } from './nutrition/weeklyAdjustment.js';
export { checkPlan } from './nutrition/checkPlan.js';
export { calculateTargets } from './nutrition/calculateTargets.js';
export { isTooLightToLose } from './nutrition/lowWeight.js';

export {
  bodySchema,
  activitySchema,
  foodHabitsSchema,
  budgetSchema,
  MIN_WEEKLY_BUDGET_PER_PERSON,
  minWeeklyBudget,
  saveCaloriesRequestSchema,
  saveRegionRequestSchema,
  consentsSchema,
  aboutYouSchema,
} from './profile/schema.js';
export type {
  Body,
  Activity,
  FoodHabits,
  SaveRegionRequest,
  Budget,
  Consents,
  AboutYou,
} from './profile/schema.js';

export {
  MAX_NAME_LENGTH,
  profileNameSchema,
  saveBodyRequestSchema,
  saveFoodHabitsRequestSchema,
  logWeightRequestSchema,
  weightEntrySchema,
  weightLogResponseSchema,
  calorieChangeSchema,
  NEW_PLAN_CALORIE_CHANGE,
  caloriesNeedNewPlan,
  MIN_FOOD_SEARCH,
  foodSearchQuerySchema,
  foodChoiceSchema,
  foodChoicesResponseSchema,
  wantedFoodsRequestSchema,
  wantedFoodSchema,
  wantedFoodsResponseSchema,
} from './profile/edit.js';
export type { SaveBodyRequest, SaveFoodHabitsRequest, WeightEntry, WeightLogResponse, CalorieChange, FoodChoice, WantedFood, WantedFoodsRequest } from './profile/edit.js';

export { healthCheckSchema, healthConditionsFor, isEligible } from './profile/healthCheck.js';
export type { HealthCheck, HealthCondition } from './profile/healthCheck.js';

export * from './planner/index.js';

export { HOME_UNITS, HOME_MEASURES, amountUnitSchema, amountToGrams, homeMeasuresOf } from './ownDishes/homeMeasures.js';
export type { AmountUnit, HomeMeasure, HomeUnit } from './ownDishes/homeMeasures.js';
export { MASALA_MIXES, masalaAnswerSchema, masalaQuestionSchema, masalaQuestionOf, masalaSchema, masalaToSeasonings, seasoningsToMasala } from './ownDishes/masala.js';
export type { Masala, MasalaAnswer, MasalaQuestion } from './ownDishes/masala.js';
export { dishFit } from './ownDishes/dishFit.js';
export type { FitFood } from './ownDishes/dishFit.js';
export * from './ownDishes/schema.js';

export {
  MAX_PINNED_MEALS,
  MAX_AVOID_FOODS,
  feedbackRatingSchema,
  feedbackReasonSchema,
  planStatusSchema,
  planMealKindSchema,
  pinnedMealSchema,
  avoidFoodIdsSchema,
  wantFoodIdsSchema,
  pinnedMealsSchema,
  savePinnedMealsRequestSchema,
  saveAvoidFoodsRequestSchema,
  createPlanRequestSchema,
  type CreatePlanRequest,
  swapMealRequestSchema,
  planDishRequestSchema,
  removeDishRequestSchema,
  planDishesQuerySchema,
  undoPlanRequestSchema,
  approvePlanRequestSchema,
  recipeFeedbackRequestSchema,
} from './plans/schema.js';
export type { FeedbackRating, FeedbackReason, PlanStatus, PlanMealKind, PinnedMeal } from './plans/schema.js';

export {
  planTotalsSchema,
  planMealResponseSchema,
  planDayMissSchema,
  planDayResponseSchema,
  planBuiltWithSchema,
  planResponseSchema,
  changedPlanResponseSchema,
  planDishSchema,
  planDishesResponseSchema,
  currentPlanResponseSchema,
  targetsResponseSchema,
} from './plans/responses.js';
export type {
  PlanTotals,
  PlanMealResponse,
  PlanDayMiss,
  PlanDayResponse,
  PlanBuiltWith,
  PlanResponse,
  ChangedPlanResponse,
  PlanDish,
  PlanDishesResponse,
  CurrentPlanResponse,
  TargetsResponse,
} from './plans/responses.js';
export { dayMisses, worseMisses } from './plans/dayMisses.js';

export { alsoBuy, gramsToBuy, mealNeeds, sumNeeds, totalNeeds, subtractPantry, choosePacks, smallestPackInr, buildGroceryList } from './grocery/groceryList.js';
export type { FoodGrams, GroceryNeed, ShopItem, PackCount, GroceryLine, GroceryList } from './grocery/groceryList.js';
export { MAX_PANTRY_ITEMS, MAX_PANTRY_GRAMS, pantryItemSchema, savePantryRequestSchema, confirmPantryRequestSchema } from './grocery/schema.js';
export type { PantryItem } from './grocery/schema.js';
export { packCountSchema, groceryLineSchema, groceryListResponseSchema, groceryPreviewResponseSchema, priceCheckSchema, pantryResponseSchema, pantryStaplesResponseSchema, pantryEstimateResponseSchema } from './grocery/responses.js';
export type { GroceryLineResponse, GroceryListResponse, GroceryPreviewResponse, PantryResponse, PantryStaple, PantryStaplesResponse, PantryEstimateResponse } from './grocery/responses.js';
export { FRESH_SHELF_LIFE_DAYS, isFreshFood, keepsUntilTomorrow, estimateLeftovers } from './grocery/leftovers.js';
export type { Leftover } from './grocery/leftovers.js';
export { USDA_CUP_GRAMS, gramsPerMl, packUnitsFor, packToGrams, gramsToPack, packLabel, pricePer100g } from './grocery/packUnits.js';
export type { PackFood } from './grocery/packUnits.js';
export { FRESH_PRICE_DAYS, OTHER_PRICE_DAYS, PRICE_SPREAD, maxPriceAgeDays, isSamplePrice, priceStatus, withPriceCheck, budgetState } from './grocery/priceCheck.js';
export type { PriceCheck, BudgetState } from './grocery/priceCheck.js';

export { recipeDetailIngredientSchema, recipeDetailResponseSchema, recipePartSchema, scaleIngredients } from './recipes/detail.js';
export type { RecipeDetailIngredient, RecipeDetailResponse, RecipePart, PortionIngredient } from './recipes/detail.js';
export { middle, parseIngredient, parseServings } from './recipes/amounts.js';
export type { AmountProblem, FoodWeight, IngredientAmount, ParsedIngredient } from './recipes/amounts.js';
