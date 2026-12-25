import { Router } from 'express';
import type { Request, Response } from 'express';
import {
  goalSelectionSchema,
  bodySchema,
  activitySchema,
  foodHabitsSchema,
  budgetSchema,
  consentsSchema,
  healthCheckSchema,
  isEligible,
  calculateTargets,
  proteinAddOnSchema,
  type ProteinAddOn,
  type Sex,
  mealSplit,
  savePinnedMealsRequestSchema,
  saveAvoidFoodsRequestSchema,
} from '@eat2goal/shared';
import { FoodModel } from '../../models/Food.js';
import { ProfileModel } from '../../models/Profile.js';
import { RecipeModel } from '../../models/Recipe.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import type { GoalParser } from '../../services/goal/GoalParser.js';
import { parseBody } from '../admin/validateBody.js';
import { z } from 'zod';

export interface ProfileRouterOptions {
  jwtSecret: string;
  goalParser: GoalParser;
}

const customGoalRequestSchema = z.object({
  text: z.string().min(1).max(500),
  currentWeightKg: z.number().positive().optional(),
});

const weighInRequestSchema = z.object({
  date: z.string().datetime(),
  weightKg: z.number().positive(),
});

export function createProfileRouter({ jwtSecret, goalParser }: ProfileRouterOptions): Router {
  const router = Router();
  const auth = requireAuth(jwtSecret);

  // POST /profile/custom-goal
  router.post('/custom-goal', auth, (req: Request, res: Response, next) => {
    try {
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

      const profile = await ProfileModel.findOneAndUpdate(
        { userId },
        {
          userId,
          mainGoal: goals.mainGoal,
          addOns: goals.addOns,
        },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
      );

      res.json(toProfileDto(profile));
    } catch (err) {
      next(err);
    }
  });

  // PUT /profile/body — step 1
  router.put('/body', auth, async (req: Request, res: Response, next) => {
    try {
      const userId = req.user!.sub;
      const data = parseBody(bodySchema, req.body);

      // The health check lists different conditions for each gender, so a new gender means asking again.
      // Only a passed check is cleared: "not eligible" stays until the user answers again.
      await ProfileModel.updateOne(
        { userId, healthEligible: true, sex: { $nin: [data.sex, null] } },
        { $unset: { healthEligible: 1 } },
      );

      const profile = await ProfileModel.findOneAndUpdate(
        { userId },
        { $set: { age: data.age, sex: data.sex, heightCm: data.heightCm, weightKg: data.weightKg } },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
      );

      res.json(toProfileDto(profile));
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

      res.json(toProfileDto(profile));
    } catch (err) {
      next(err);
    }
  });

  // PUT /profile/food-habits — step 3
  router.put('/food-habits', auth, async (req: Request, res: Response, next) => {
    try {
      const userId = req.user!.sub;
      const data = parseBody(foodHabitsSchema, req.body);

      const profile = await ProfileModel.findOneAndUpdate(
        { userId },
        {
          $set: {
            dietType: data.dietType,
            allergens: data.allergens,
            dislikes: data.dislikes,
            foodStyle: data.foodStyle,
            region: data.region,
          },
        },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
      );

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
      };

      // Compute targets if we have all required fields
      if (
        profile.age != null &&
        profile.sex != null &&
        profile.heightCm != null &&
        profile.weightKg != null &&
        profile.activityLevel != null &&
        profile.mainGoal != null
      ) {
        const targets = calculateTargets({
          age: profile.age,
          sex: profile.sex as Sex,
          heightCm: profile.heightCm,
          weightKg: profile.weightKg,
          activity: profile.activityLevel as 'sitting' | 'light' | 'active' | 'very_active',
          mainGoal: profile.mainGoal as 'lose' | 'gain' | 'build_muscle' | 'eat_healthy',
          // Only protein add-ons change the targets. Budget, quick meals and home style stay on the profile for the planner.
          addOns: (profile.addOns ?? []).filter(
            (addOn): addOn is ProteinAddOn => proteinAddOnSchema.safeParse(addOn).success,
          ),
          indianAdjustment: false,
        });
        update.targets = targets;
      }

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

      const split = mealSplit({
        calories: profile.targets.calories,
        protein: profile.targets.protein,
        fat: profile.targets.fat,
        carbs: profile.targets.carbs,
      });

      res.json({ targets: profile.targets, mealSplit: split });
    } catch (err) {
      next(err);
    }
  });

  // POST /profile/weights
  router.post('/weights', auth, async (req: Request, res: Response, next) => {
    try {
      const userId = req.user!.sub;
      const data = parseBody(weighInRequestSchema, req.body);

      const profile = await ProfileModel.findOneAndUpdate(
        { userId },
        { $push: { weightsHistory: { date: new Date(data.date), weightKg: data.weightKg } } },
        { new: true, upsert: true, setDefaultsOnInsert: true },
      );

      res.json({ weightsHistory: profile.weightsHistory });
    } catch (err) {
      next(err);
    }
  });

  // PUT /profile/pinned-meals: replaces the whole list
  router.put('/pinned-meals', auth, async (req: Request, res: Response, next) => {
    try {
      const { pinnedMeals } = parseBody(savePinnedMealsRequestSchema, req.body);

      const recipes = await RecipeModel.find({ _id: { $in: pinnedMeals.map((p) => p.recipeId) }, status: 'approved' })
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

      if ((await FoodModel.countDocuments({ _id: { $in: avoidFoodIds } })) !== avoidFoodIds.length) {
        throw new ApiError(400, 'UNKNOWN_FOOD', 'The list has a food that does not exist');
      }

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
  };
}
