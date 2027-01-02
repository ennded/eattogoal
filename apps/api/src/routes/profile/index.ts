import { Router } from 'express';
import type { Request, Response } from 'express';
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
import { ProfileModel, type IProfile } from '../../models/Profile.js';
import { RecipeModel } from '../../models/Recipe.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import type { GoalParser } from '../../services/goal/GoalParser.js';
import { isWeightLossPaused, loadEligibleProfile } from '../../services/planner/plannerContext.js';
import { logWeight, toWeightEntries } from '../../services/profile/weightLog.js';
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
 * After new goals, body, weight or activity answers: targets that were calculated before are calculated again. Answers
 * with the profile, and with the calories before and after when there were any.
 */
async function refreshedProfile(profile: IProfile) {
  const targets = profile.targets && recalculateTargets(profile);
  if (!targets) return toProfileDto(profile);
  const saved = (await ProfileModel.findOneAndUpdate({ _id: profile._id }, { $set: { targets } }, { returnDocument: 'after' })) ?? profile;
  const calorieChange: CalorieChange = { before: profile.targets!.calories, after: targets.calories };
  return { ...toProfileDto(saved), calorieChange };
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

      // A goal that is already "lose weight" is not changed here: only new weight-loss plans are paused.
      const old = await ProfileModel.findOne({ userId }, { mainGoal: 1, weightKg: 1, heightCm: 1 }).lean();
      if (old && old.mainGoal !== 'lose' && isTooLightToLose(goals.mainGoal, old.weightKg, old.heightCm)) {
        throw new ApiError(409, 'GOAL_NOT_SAFE', 'At your weight, losing more may not be good for you. Choose "Eat healthy", or talk to a doctor first.');
      }

      const profile = await ProfileModel.findOneAndUpdate(
        { userId },
        {
          userId,
          mainGoal: goals.mainGoal,
          addOns: goals.addOns,
        },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
      );

      res.json(await refreshedProfile(profile));
    } catch (err) {
      next(err);
    }
  });

  // PUT /profile/body — step 1, and "About me" in Profile
  router.put('/body', auth, async (req: Request, res: Response, next) => {
    try {
      const userId = req.user!.sub;
      const data = parseBody(saveBodyRequestSchema, req.body);

      // The health check lists different conditions for each gender, so a new gender means asking again.
      // Only a passed check is cleared: "not eligible" stays until the user answers again.
      await ProfileModel.updateOne(
        { userId, healthEligible: true, sex: { $nin: [data.sex, null] } },
        { $unset: { healthEligible: 1 } },
      );

      // After About you a new weight is also an entry in the weight log. First, so a retry never loses the entry.
      if (await ProfileModel.exists({ userId, aboutYouComplete: true, weightKg: { $ne: data.weightKg } })) {
        await logWeight(userId, data.weightKg, now());
      }

      const profile = await ProfileModel.findOneAndUpdate(
        { userId },
        {
          $set: { age: data.age, sex: data.sex, heightCm: data.heightCm, weightKg: data.weightKg, ...(data.name ? { name: data.name } : {}) },
          ...(data.name === '' ? { $unset: { name: 1 } } : {}),
        },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
      );

      res.json(await refreshedProfile(profile));
    } catch (err) {
      next(err);
    }
  });

  // PUT /profile/activity — step 2
  router.put('/activity', auth, async (req: Request, res: Response, next) => {
    try {
      const userId = req.user!.sub;
      const data = parseBody(activitySchema, req.body);

      const profile = await ProfileModel.findOneAndUpdate(
        { userId },
        { $set: { activityLevel: data.activityLevel, workoutDaysPerWeek: data.workoutDaysPerWeek } },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
      );

      res.json(await refreshedProfile(profile));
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

      const profile = await ProfileModel.findOneAndUpdate(
        { userId },
        {
          $set: {
            dietType: data.dietType,
            allergens: data.allergens,
            dislikes: data.dislikes,
            foodStyle: data.foodStyle,
            region: data.region,
            ...(data.avoidFoodIds ? { avoidFoodIds: data.avoidFoodIds } : {}),
          },
        },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
      );

      res.json(toProfileDto(profile));
    } catch (err) {
      next(err);
    }
  });

  // PUT /profile/region: changes only the region. The next plan uses it.
  router.put('/region', auth, async (req: Request, res: Response, next) => {
    try {
      const { region } = parseBody(saveRegionRequestSchema, req.body);
      const profile = await ProfileModel.findOneAndUpdate({ userId: req.user!.sub }, { $set: { region } }, { returnDocument: 'after' });
      if (!profile) throw new ApiError(404, 'NOT_FOUND', 'Profile not found');
      res.json(toProfileDto(profile));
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
      if (
        data.weeklyBudgetInr < lowest &&
        !(await ProfileModel.exists({ userId, weeklyBudgetInr: data.weeklyBudgetInr, householdSize: data.householdSize }))
      ) {
        const people = data.householdSize === 1 ? '1 person' : `${data.householdSize} people`;
        throw new ApiError(400, 'BUDGET_TOO_LOW', `Choose at least Rs ${lowest.toLocaleString('en-IN')} a week for ${people}.`);
      }

      const profile = await ProfileModel.findOneAndUpdate(
        { userId },
        {
          $set: {
            weeklyBudgetInr: data.weeklyBudgetInr,
            householdSize: data.householdSize,
            treatMealsPerWeek: data.treatMealsPerWeek,
          },
        },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
      );

      res.json(toProfileDto(profile));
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

      await ProfileModel.findOneAndUpdate(
        { userId },
        { $set: { healthEligible: eligible } },
        { upsert: true, setDefaultsOnInsert: true },
      );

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

      const profile = await ProfileModel.findOne({ userId });
      if (!profile) throw new ApiError(404, 'NOT_FOUND', 'Profile not found. Complete earlier steps first.');

      if (profile.healthEligible === false) {
        throw new ApiError(403, 'NOT_ELIGIBLE', 'User is not eligible for a meal plan. Please consult a doctor.');
      }
      if (profile.healthEligible !== true) {
        throw new ApiError(400, 'HEALTH_CHECK_REQUIRED', 'Complete the health check first.');
      }

      const update: Record<string, unknown> = {
        dataProcessingConsent: true,
        consentedAt: new Date(),
        aboutYouComplete: true,
        // The weight log starts with the weight from About you.
        ...(profile.weightKg != null && profile.weightsHistory.length === 0 ? { weightsHistory: [{ date: now(), weightKg: profile.weightKg }] } : {}),
      };

      // Undefined when a field is still missing
      const targets = recalculateTargets(profile);
      if (targets) update.targets = targets;

      const updated = await ProfileModel.findOneAndUpdate(
        { userId },
        { $set: update },
        { returnDocument: 'after' },
      );

      res.json(toProfileDto(updated!));
    } catch (err) {
      next(err);
    }
  });

  // GET /profile/targets
  router.get('/targets', auth, async (req: Request, res: Response, next) => {
    try {
      const userId = req.user!.sub;
      const profile = await ProfileModel.findOne({ userId });

      if (!profile) throw new ApiError(404, 'NOT_FOUND', 'Profile not found');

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
      const { targets: old, sex } = await loadEligibleProfile(userId);
      const range = calorieRange(old!.baseCalories ?? old!.calories, sex as Sex);
      if (calories < range.floor) {
        throw new ApiError(400, 'CALORIES_BELOW_FLOOR', `${range.floor} kcal is the lowest amount we plan for you.`);
      }
      if (!isInCalorieRange(calories, range)) {
        throw new ApiError(400, 'CALORIES_OUT_OF_RANGE', `Choose between ${range.min} and ${range.max} kcal a day.`);
      }
      const targets = withCalories(old!, calories);
      // Only if the targets are still the ones just checked: new answers may have changed them at the same moment.
      const saved = await ProfileModel.updateOne(
        { userId, 'targets.calories': old!.calories, 'targets.protein': old!.protein, 'targets.tdee': old!.tdee },
        { $set: { targets } },
      );
      if (saved.matchedCount === 0) throw new ApiError(409, 'TARGETS_CHANGED', 'Your targets were just updated. Load them again and retry.');
      res.json(toTargetsDto(targets, sex));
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
      await loadEligibleProfile(userId);

      const profile = await logWeight(userId, weightKg, now());
      if (!profile) throw new ApiError(404, 'NOT_FOUND', 'Profile not found');
      res.json({ ...(await refreshedProfile(profile)), weights: toWeightEntries(profile.weightsHistory) });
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

      const profile = await ProfileModel.findOneAndUpdate(
        { userId: req.user!.sub },
        { $set: { pinnedMeals } },
        { returnDocument: 'after' },
      );
      if (!profile) throw new ApiError(404, 'NOT_FOUND', 'Profile not found');
      res.json(toProfileDto(profile));
    } catch (err) {
      next(err);
    }
  });

  // PUT /profile/avoid-foods: replaces the whole "I avoid" list
  router.put('/avoid-foods', auth, async (req: Request, res: Response, next) => {
    try {
      const { avoidFoodIds } = parseBody(saveAvoidFoodsRequestSchema, req.body);
      await assertFoodsExist(avoidFoodIds);

      const profile = await ProfileModel.findOneAndUpdate(
        { userId: req.user!.sub },
        { $set: { avoidFoodIds } },
        { returnDocument: 'after' },
      );
      if (!profile) throw new ApiError(404, 'NOT_FOUND', 'Profile not found');
      res.json(toProfileDto(profile));
    } catch (err) {
      next(err);
    }
  });

  // GET /profile
  router.get('/', auth, async (req: Request, res: Response, next) => {
    try {
      const userId = req.user!.sub;
      const profile = await ProfileModel.findOne({ userId });

      if (!profile) throw new ApiError(404, 'NOT_FOUND', 'Profile not found');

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
    targets: p.targets,
    /** The goal is "lose weight" and the weight is already low: no new weight-loss plans. */
    weightLossPaused: isWeightLossPaused(p),
  };
}
