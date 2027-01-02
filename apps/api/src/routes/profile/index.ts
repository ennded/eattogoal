import { Router } from 'express';
import type { Request, Response } from 'express';
import { Types } from 'mongoose';
import {
  goalSelectionSchema,
  saveBodyRequestSchema,
  activitySchema,
  saveFoodHabitsRequestSchema,
  isTooLightToLose,
  logWeightRequestSchema,
  type CalorieChange,
  type WeightLogResponse,
  budgetSchema,
  consentsSchema,
  healthCheckSchema,
  isEligible,
  calorieRange,
  isInCalorieRange,
  minWeeklyBudget,
  saveCaloriesRequestSchema,
  type Sex,
  savePinnedMealsRequestSchema,
  saveAvoidFoodsRequestSchema,
  saveRegionRequestSchema,
} from '@eat2goal/shared';
import { FoodModel } from '../../models/Food.js';
import type { IProfile } from '../../models/Profile.js';
import { RecipeModel } from '../../models/Recipe.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import type { GoalParser } from '../../services/goal/GoalParser.js';
import { assertEligible, isWeightLossPaused, loadEligibleProfile } from '../../services/planner/plannerContext.js';
import { readProfile, updateProfile } from '../../services/profile/profileStore.js';
import { assertWantedFoodsFit } from '../../services/profile/wantedFoods.js';
import { addWeighIn, toWeightEntries } from '../../services/profile/weightLog.js';
import { recalculateTargets, toTargetsDto, withCalories } from '../../services/profile/targets.js';
import { parseBody } from '../admin/validateBody.js';
import { z } from 'zod';

export interface ProfileRouterOptions {
  jwtSecret: string;
  /** Missing: a typed goal is off, as in production. */
  goalParser?: GoalParser;
  /** The clock. Tests pass a fixed one. */
  now?: () => Date;
}

const customGoalRequestSchema = z.object({
  text: z.string().min(1).max(500),
  currentWeightKg: z.number().positive().optional(),
});

/**
 * Saves answers in one step, for a user with or without a profile. Targets that were calculated before are calculated again,
 * in the same save. Answers with the profile, and with the calories before and after when there were any.
 */
async function saveAnswers(userId: string, change: (profile: IProfile) => void) {
  let calorieChange: CalorieChange | undefined;
  const profile = await updateProfile(
    userId,
    (p) => {
      change(p);
      calorieChange = refreshTargets(p);
    },
    { create: true },
  );
  return { ...toProfileDto(profile!), ...(calorieChange ? { calorieChange } : {}) };
}

function refreshTargets(profile: IProfile): CalorieChange | undefined {
  const old = profile.targets;
  const targets = old && recalculateTargets(profile);
  if (!targets) return undefined;
  profile.targets = targets;
  return { before: old.calories, after: targets.calories };
}

const notFound = (message = 'Profile not found') => new ApiError(404, 'NOT_FOUND', message);

/** Changes a profile that must be there already. */
async function changeProfile(userId: string, change: (profile: IProfile) => void): Promise<IProfile> {
  const profile = await updateProfile(userId, change);
  if (!profile) throw notFound();
  return profile;
}

/** The foods of an "I avoid" list must exist. */
async function assertFoodsExist(ids: string[]): Promise<void> {
  if ((await FoodModel.countDocuments({ _id: { $in: ids } })) !== ids.length) {
    throw new ApiError(400, 'UNKNOWN_FOOD', 'The list has a food that does not exist');
  }
}

export function createProfileRouter({ jwtSecret, goalParser, now = () => new Date() }: ProfileRouterOptions): Router {
  const router = Router();
  const auth = requireAuth(jwtSecret);

  // POST /profile/custom-goal
  router.post('/custom-goal', auth, (req: Request, res: Response, next) => {
    try {
      if (!goalParser) throw new ApiError(403, 'CUSTOM_GOAL_OFF', 'Typed goals are not available. Please pick one of the goals.');
      const { text, currentWeightKg } = parseBody(customGoalRequestSchema, req.body);
      const result = goalParser.parse(text, currentWeightKg);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // PUT /profile/goals
  router.put('/goals', auth, async (req: Request, res: Response, next) => {
    try {
      const userId = req.user!.sub;
      const goals = parseBody(goalSelectionSchema, req.body);

      const body = await saveAnswers(userId, (profile) => {
        // A goal that is already "lose weight" is not changed here: only new weight-loss plans are paused.
        if (profile.mainGoal !== 'lose' && isTooLightToLose(goals.mainGoal, profile.weightKg, profile.heightCm)) {
          throw new ApiError(409, 'GOAL_NOT_SAFE', 'At your weight, losing more may not be good for you. Choose "Eat healthy", or talk to a doctor first.');
        }
        profile.mainGoal = goals.mainGoal;
        profile.addOns = goals.addOns;
      });
      res.json(body);
    } catch (err) {
      next(err);
    }
  });

  // PUT /profile/body — step 1, and "About me" in Profile
  router.put('/body', auth, async (req: Request, res: Response, next) => {
    try {
      const userId = req.user!.sub;
      const data = parseBody(saveBodyRequestSchema, req.body);

      const moment = now();
      const body = await saveAnswers(userId, (profile) => {
        // The health check lists different conditions for each gender, so a new gender means asking again.
        // Only a passed check is cleared: "not eligible" stays until the user answers again.
        if (profile.healthEligible === true && profile.sex && profile.sex !== data.sex) profile.healthEligible = undefined;
        // After About you a new weight is also an entry in the weight log.
        if (profile.aboutYouComplete && profile.weightKg !== data.weightKg) addWeighIn(profile, data.weightKg, moment);
        profile.age = data.age;
        profile.sex = data.sex;
        profile.heightCm = data.heightCm;
        profile.weightKg = data.weightKg;
        // Without a name the saved one stays. An empty one removes it.
        if (data.name !== undefined) profile.name = data.name || undefined;
      });
      res.json(body);
    } catch (err) {
      next(err);
    }
  });

  // PUT /profile/activity — step 2
  router.put('/activity', auth, async (req: Request, res: Response, next) => {
    try {
      const userId = req.user!.sub;
      const data = parseBody(activitySchema, req.body);

      const body = await saveAnswers(userId, (profile) => {
        profile.activityLevel = data.activityLevel;
        profile.workoutDaysPerWeek = data.workoutDaysPerWeek;
      });
      res.json(body);
    } catch (err) {
      next(err);
    }
  });

  // PUT /profile/food-habits — step 3, and "Food" in Profile
  router.put('/food-habits', auth, async (req: Request, res: Response, next) => {
    try {
      const userId = req.user!.sub;
      const data = parseBody(saveFoodHabitsRequestSchema, req.body);
      if (data.avoidFoodIds) await assertFoodsExist(data.avoidFoodIds);
      if (data.wantFoodIds?.length) {
        // The avoid list that will be saved: the new one, else the one that stays.
        const avoidFoodIds = data.avoidFoodIds ?? ((await readProfile(userId, ['avoidFoodIds']))?.avoidFoodIds ?? []).map(String);
        await assertWantedFoodsFit(data.wantFoodIds, { ...data, avoidFoodIds });
      }

      const profile = await updateProfile(
        userId,
        (p) => {
          p.dietType = data.dietType;
          p.allergens = data.allergens;
          p.dislikes = data.dislikes;
          p.foodStyle = data.foodStyle;
          p.region = data.region;
          if (data.wantFoodIds) p.wantFoodIds = data.wantFoodIds.map((id) => new Types.ObjectId(id));
          if (data.avoidFoodIds) p.avoidFoodIds = data.avoidFoodIds.map((id) => new Types.ObjectId(id));
        },
        { create: true },
      );

      res.json(toProfileDto(profile!));
    } catch (err) {
      next(err);
    }
  });

  // PUT /profile/region: changes only the region. The next plan uses it.
  router.put('/region', auth, async (req: Request, res: Response, next) => {
    try {
      const { region } = parseBody(saveRegionRequestSchema, req.body);
      res.json(toProfileDto(await changeProfile(req.user!.sub, (profile) => void (profile.region = region))));
    } catch (err) {
      next(err);
    }
  });

  // PUT /profile/budget — step 4
  router.put('/budget', auth, async (req: Request, res: Response, next) => {
    try {
      const userId = req.user!.sub;
      const data = parseBody(budgetSchema, req.body);

      // Only a new budget must reach the minimum: a lower one from before this rule can be sent again as it is.
      const lowest = minWeeklyBudget(data.householdSize);
      const profile = await updateProfile(
        userId,
        (p) => {
          if (data.weeklyBudgetInr < lowest && (p.weeklyBudgetInr !== data.weeklyBudgetInr || p.householdSize !== data.householdSize)) {
            const people = data.householdSize === 1 ? '1 person' : `${data.householdSize} people`;
            throw new ApiError(400, 'BUDGET_TOO_LOW', `Choose at least Rs ${lowest.toLocaleString('en-IN')} a week for ${people}.`);
          }
          p.weeklyBudgetInr = data.weeklyBudgetInr;
          p.householdSize = data.householdSize;
          p.treatMealsPerWeek = data.treatMealsPerWeek;
        },
        { create: true },
      );

      res.json(toProfileDto(profile!));
    } catch (err) {
      next(err);
    }
  });

  // POST /profile/health-check — step 5 (one yes/no; we never learn or store which condition)
  router.post('/health-check', auth, async (req: Request, res: Response, next) => {
    try {
      const userId = req.user!.sub;
      const answers = parseBody(healthCheckSchema, req.body);
      const eligible = isEligible(answers);

      await updateProfile(userId, (profile) => void (profile.healthEligible = eligible), { create: true });

      if (!eligible) {
        res.json({ eligible: false, doctorMessage: true });
        return;
      }

      res.json({ eligible: true, doctorMessage: false });
    } catch (err) {
      next(err);
    }
  });

  // PUT /profile/consents — step 6 (final step; computes and stores targets)
  router.put('/consents', auth, async (req: Request, res: Response, next) => {
    try {
      const userId = req.user!.sub;
      parseBody(consentsSchema, req.body);

      const moment = now();
      const updated = await updateProfile(userId, (profile) => {
        if (profile.healthEligible === false) {
          throw new ApiError(403, 'NOT_ELIGIBLE', 'User is not eligible for a meal plan. Please consult a doctor.');
        }
        if (profile.healthEligible !== true) {
          throw new ApiError(400, 'HEALTH_CHECK_REQUIRED', 'Complete the health check first.');
        }
        profile.dataProcessingConsent = true;
        profile.consentedAt = new Date();
        profile.aboutYouComplete = true;
        // The weight log starts with the weight from About you.
        if (profile.weightKg != null && profile.weightsHistory.length === 0) profile.weightsHistory = [{ date: moment, weightKg: profile.weightKg }];
        // Undefined when a field is still missing
        profile.targets = recalculateTargets(profile) ?? profile.targets;
      });
      if (!updated) throw notFound('Profile not found. Complete earlier steps first.');

      res.json(toProfileDto(updated));
    } catch (err) {
      next(err);
    }
  });

  // GET /profile/targets
  router.get('/targets', auth, async (req: Request, res: Response, next) => {
    try {
      const profile = await readProfile(req.user!.sub);
      if (!profile) throw notFound();

      if (profile.healthEligible === false) {
        throw new ApiError(403, 'NOT_ELIGIBLE', 'Not eligible for a meal plan. Please consult a doctor.');
      }

      if (!profile.aboutYouComplete) {
        throw new ApiError(400, 'ABOUT_YOU_INCOMPLETE', 'Complete the About you flow first.');
      }

      if (!profile.targets) {
        throw new ApiError(400, 'TARGETS_NOT_COMPUTED', 'Targets not yet computed. Complete all steps.');
      }

      res.json(toTargetsDto(profile.targets, profile.sex));
    } catch (err) {
      next(err);
    }
  });

  // PUT /profile/calories: up to 10% around the calculated target, never below the calorie floor
  router.put('/calories', auth, async (req: Request, res: Response, next) => {
    try {
      const userId = req.user!.sub;
      const { calories } = parseBody(saveCaloriesRequestSchema, req.body);
      const profile = await changeProfile(userId, (p) => {
        assertEligible(p);
        const old = p.targets!;
        const range = calorieRange(old.baseCalories ?? old.calories, p.sex as Sex);
        if (calories < range.floor) {
          throw new ApiError(400, 'CALORIES_BELOW_FLOOR', `${range.floor} kcal is the lowest amount we plan for you.`);
        }
        if (!isInCalorieRange(calories, range)) {
          throw new ApiError(400, 'CALORIES_OUT_OF_RANGE', `Choose between ${range.min} and ${range.max} kcal a day.`);
        }
        p.targets = withCalories(old, calories);
      });
      res.json(toTargetsDto(profile.targets!, profile.sex));
    } catch (err) {
      next(err);
    }
  });

  // GET /profile/weights: the user's own weight log
  router.get('/weights', auth, async (req: Request, res: Response, next) => {
    try {
      const profile = await loadEligibleProfile(req.user!.sub);
      const body: WeightLogResponse = { weights: toWeightEntries(profile.weightsHistory) };
      res.json(body);
    } catch (err) {
      next(err);
    }
  });

  // POST /profile/weights: today's weight. A second one on the same day replaces the first.
  router.post('/weights', auth, async (req: Request, res: Response, next) => {
    try {
      const userId = req.user!.sub;
      const { weightKg } = parseBody(logWeightRequestSchema, req.body);
      const moment = now();
      let calorieChange: CalorieChange | undefined;
      const profile = await changeProfile(userId, (p) => {
        assertEligible(p);
        addWeighIn(p, weightKg, moment);
        calorieChange = refreshTargets(p);
      });
      res.json({ ...toProfileDto(profile), ...(calorieChange ? { calorieChange } : {}), weights: toWeightEntries(profile.weightsHistory) });
    } catch (err) {
      next(err);
    }
  });

  // PUT /profile/pinned-meals: replaces the whole list
  router.put('/pinned-meals', auth, async (req: Request, res: Response, next) => {
    try {
      const { pinnedMeals } = parseBody(savePinnedMealsRequestSchema, req.body);

      const recipes = await RecipeModel.find({ _id: { $in: pinnedMeals.map((p) => p.recipeId) }, status: 'approved', hidden: { $ne: true } })
        .select('mealTypes')
        .lean();
      const slotsById = new Map(recipes.map((r) => [r._id.toString(), r.mealTypes]));
      for (const pin of pinnedMeals) {
        const slots = slotsById.get(pin.recipeId.toLowerCase());
        if (!slots) throw new ApiError(400, 'UNKNOWN_RECIPE', `Unknown recipe "${pin.recipeId}"`);
        if (!slots.includes(pin.slot)) throw new ApiError(400, 'WRONG_SLOT', `Recipe "${pin.recipeId}" is not a ${pin.slot} recipe`);
      }

      const pins = pinnedMeals.map((pin) => ({ ...pin, recipeId: new Types.ObjectId(pin.recipeId) }));
      res.json(toProfileDto(await changeProfile(req.user!.sub, (profile) => void (profile.pinnedMeals = pins))));
    } catch (err) {
      next(err);
    }
  });

  // PUT /profile/avoid-foods: replaces the whole "I avoid" list
  router.put('/avoid-foods', auth, async (req: Request, res: Response, next) => {
    try {
      const { avoidFoodIds } = parseBody(saveAvoidFoodsRequestSchema, req.body);
      await assertFoodsExist(avoidFoodIds);

      const ids = avoidFoodIds.map((id) => new Types.ObjectId(id));
      res.json(toProfileDto(await changeProfile(req.user!.sub, (profile) => void (profile.avoidFoodIds = ids))));
    } catch (err) {
      next(err);
    }
  });

  // GET /profile
  router.get('/', auth, async (req: Request, res: Response, next) => {
    try {
      const profile = await readProfile(req.user!.sub);
      if (!profile) throw notFound();
      res.json(toProfileDto(profile));
    } catch (err) {
      next(err);
    }
  });

  return router;
}

function toProfileDto(p: {
  userId: { toString(): string };
  name?: string;
  mainGoal: string;
  addOns: string[];
  targetWeightKg?: number;
  targetDate?: Date;
  age?: number;
  sex?: string;
  heightCm?: number;
  weightKg?: number;
  activityLevel?: string;
  workoutDaysPerWeek?: number;
  dietType?: string;
  allergens?: string[];
  dislikes?: string[];
  foodStyle?: string;
  region?: string;
  weeklyBudgetInr?: number;
  householdSize?: number;
  treatMealsPerWeek?: number;
  healthEligible?: boolean;
  dataProcessingConsent?: boolean;
  aboutYouComplete?: boolean;
  pinnedMeals?: { recipeId: { toString(): string }; weekday: number; slot: string }[];
  avoidFoodIds?: { toString(): string }[];
  wantFoodIds?: { toString(): string }[];
  targets?: {
    calcVersion: string;
    calories: number;
    protein: number;
    fat: number;
    carbs: number;
    bmr: number;
    tdee: number;
  };
}) {
  return {
    userId: p.userId.toString(),
    name: p.name,
    mainGoal: p.mainGoal,
    addOns: p.addOns,
    targetWeightKg: p.targetWeightKg,
    targetDate: p.targetDate?.toISOString(),
    age: p.age,
    sex: p.sex,
    heightCm: p.heightCm,
    weightKg: p.weightKg,
    activityLevel: p.activityLevel,
    workoutDaysPerWeek: p.workoutDaysPerWeek,
    dietType: p.dietType,
    allergens: p.allergens,
    dislikes: p.dislikes,
    foodStyle: p.foodStyle,
    region: p.region,
    weeklyBudgetInr: p.weeklyBudgetInr,
    householdSize: p.householdSize,
    treatMealsPerWeek: p.treatMealsPerWeek,
    healthEligible: p.healthEligible,
    dataProcessingConsent: p.dataProcessingConsent,
    aboutYouComplete: p.aboutYouComplete,
    pinnedMeals: (p.pinnedMeals ?? []).map((pin) => ({ recipeId: pin.recipeId.toString(), weekday: pin.weekday, slot: pin.slot })),
    avoidFoodIds: (p.avoidFoodIds ?? []).map((id) => id.toString()),
    wantFoodIds: (p.wantFoodIds ?? []).map((id) => id.toString()),
    targets: p.targets,
    /** The goal is "lose weight" and the weight is already low: no new weight-loss plans. */
    weightLossPaused: isWeightLossPaused(p),
  };
}
