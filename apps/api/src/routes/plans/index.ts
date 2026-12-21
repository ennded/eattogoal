import { randomInt } from 'node:crypto';
import { Router } from 'express';
import mongoose, { type HydratedDocument } from 'mongoose';
import {
  WEEK_DAYS,
  approvePlanRequestSchema,
  buildWeek,
  createPlanRequestSchema,
  createRng,
  findOutdatedMeals,
  isNumberWarning,
  swapMeal,
  swapMealRequestSchema,
  type MealRef,
  type PlanContext,
} from '@eat2goal/shared';
import { MealHistoryModel } from '../../models/MealHistory.js';
import { MealPlanModel, type MealPlanDocument } from '../../models/MealPlan.js';
import { ProfileModel } from '../../models/Profile.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { validateObjectIdParam } from '../../middleware/validateObjectIdParam.js';
import { loadGroceryList, planGrocery } from '../../services/grocery/groceryList.js';
import { addDays, dayText, daysBetween, indiaToday, parseDay } from '../../services/planner/planDates.js';
import { loadEligibleProfile, loadPlannerContext, notEligibleError } from '../../services/planner/plannerContext.js';
import { parseBody } from '../admin/validateBody.js';
import { toDayDocument, toPlanDto, toWeekDays } from './planMapping.js';

/** A plan may start today or up to this many days ahead. */
const MAX_DAYS_AHEAD = 7;

export interface PlansRouterOptions {
  jwtSecret: string;
  /** The clock. Tests pass a fixed one. */
  now?: () => Date;
}

type PlanDoc = HydratedDocument<MealPlanDocument>;

/** The user id is always part of the query, so another user's plan looks the same as no plan. */
async function findOwnPlan(userId: string, planId: string): Promise<PlanDoc> {
  const plan = await MealPlanModel.findOne({ _id: planId, userId });
  if (!plan) throw new ApiError(404, 'NOT_FOUND', 'Plan not found');
  return plan;
}

/** Someone who is out of scope gets the doctor message, never a plan (also not an older one). */
async function assertNotOutOfScope(userId: string): Promise<void> {
  if (await ProfileModel.exists({ userId, healthEligible: false })) throw notEligibleError();
}

/**
 * Approved plans that hold their days. A plan approved before the grocery list existed has no saved grams:
 * the user is told to build a new plan, so the old one must not block that.
 */
const LOCKED = { status: 'approved', grocery: { $exists: true } } as const;

async function assertNoApprovedOverlap(userId: string, weekStart: Date): Promise<void> {
  const overlapping = { $gt: addDays(weekStart, -WEEK_DAYS), $lt: addDays(weekStart, WEEK_DAYS) };
  if (await MealPlanModel.exists({ userId, ...LOCKED, weekStart: overlapping })) {
    throw new ApiError(409, 'PLAN_ALREADY_APPROVED', 'You already approved a plan for these days.');
  }
}

function assertNotOver(plan: PlanDoc, today: Date): void {
  if (addDays(plan.weekStart, WEEK_DAYS) <= today) throw new ApiError(409, 'PLAN_EXPIRED', 'This plan is over. Build a new plan.');
}

function assertUpToDate(plan: PlanDoc, context: PlanContext, skip?: MealRef): void {
  if (findOutdatedMeals(toWeekDays(plan), context, skip).length > 0) {
    throw new ApiError(409, 'PLAN_OUTDATED', 'Some meals no longer fit your profile. Build a new plan.');
  }
}

/** Saves only if nobody changed the plan since it was read (see optimisticConcurrency on the model). */
async function savePlan(plan: PlanDoc): Promise<void> {
  try {
    await plan.save();
  } catch (err) {
    if (err instanceof mongoose.Error.VersionError) {
      throw new ApiError(409, 'PLAN_CHANGED', 'The plan was changed at the same time. Load it again and retry.');
    }
    throw err;
  }
}

/** One history row for each recipe meal. Running it again adds nothing. */
async function writeHistory(plan: PlanDoc): Promise<void> {
  const operations = plan.days.flatMap((day) =>
    day.meals
      .filter((meal) => meal.kind === 'recipe')
      .map((meal) => ({
        updateOne: {
          filter: { userId: plan.userId, date: day.date, slot: meal.slot, recipeId: meal.recipeId! },
          update: { $setOnInsert: { planId: plan._id, portion: meal.portion } },
          upsert: true,
        },
      })),
  );
  if (operations.length === 0) return;
  try {
    await MealHistoryModel.bulkWrite(operations, { ordered: false });
  } catch (err) {
    // Two approvals at the same moment: the row is already there, which is what we want.
    if ((err as { code?: number }).code !== 11000) throw err;
  }
}

/** The newest plan that covers today, else the next one. A draft on days of an approved plan is left out. */
async function findCurrentPlan(userId: string, today: Date): Promise<PlanDoc | null> {
  const plans = await MealPlanModel.find({ userId, weekStart: { $gt: addDays(today, -WEEK_DAYS) } })
    .sort({ weekStart: 1, createdAt: -1, _id: -1 })
    .select('weekStart status createdAt grocery.householdSize')
    .lean();
  const approved = plans.filter((p) => p.status === 'approved' && p.grocery);
  const usable = plans.filter(
    (p) => p.status === 'approved' || !approved.some((a) => Math.abs(daysBetween(a.weekStart, p.weekStart)) < WEEK_DAYS),
  );
  const covering = usable.filter((p) => p.weekStart <= today).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const chosen = covering[0] ?? usable[0]; // the list is sorted: the first one is the next to start
  return chosen ? MealPlanModel.findOne({ _id: chosen._id, userId }) : null;
}

export function createPlansRouter({ jwtSecret, now = () => new Date() }: PlansRouterOptions): Router {
  const router = Router();
  router.use(requireAuth(jwtSecret));
  router.param('id', validateObjectIdParam);

  // POST /plans: builds a draft week
  router.post('/', async (req, res, next) => {
    try {
      const userId = req.user!.sub;
      const body = parseBody(createPlanRequestSchema, req.body ?? {});
      const moment = now();
      const today = indiaToday(moment);
      const weekStart = body.weekStart ? parseDay(body.weekStart) : today;
      if (weekStart < today || weekStart > addDays(today, MAX_DAYS_AHEAD)) {
        throw new ApiError(400, 'INVALID_WEEK_START', `weekStart must be today or up to ${MAX_DAYS_AHEAD} days ahead`);
      }

      const profile = await loadEligibleProfile(userId);
      await assertNoApprovedOverlap(userId, weekStart);

      const context = await loadPlannerContext(profile, moment, weekStart);
      const seed = randomInt(2 ** 32);
      const week = buildWeek(
        {
          ...context,
          weekStart: dayText(weekStart),
          pins: profile.pinnedMeals.map((pin) => ({ recipeId: pin.recipeId.toString(), weekday: pin.weekday, slot: pin.slot })),
          treatMealsPerWeek: profile.treatMealsPerWeek ?? 0,
        },
        createRng(seed),
      );
      if (!week.days.some((day) => day.meals.some((meal) => meal.kind === 'recipe'))) {
        throw new ApiError(409, 'NO_RECIPES', 'We could not find recipes that fit your diet, allergies and dislikes.');
      }

      const plan = await MealPlanModel.create({
        userId: profile.userId,
        weekStart,
        seed,
        status: 'draft',
        warnings: week.warnings,
        summary: {
          averages: week.averages,
          estimatedGroceryCostInr: week.estimatedGroceryCostInr,
          newMealCount: week.newMealCount,
          treatCount: week.treatCount,
        },
        days: week.days.map(toDayDocument),
      });
      res.status(201).json(toPlanDto(plan));
    } catch (err) {
      next(err);
    }
  });

  // GET /plans/current
  router.get('/current', async (req, res, next) => {
    try {
      const userId = req.user!.sub;
      await assertNotOutOfScope(userId);
      const plan = await findCurrentPlan(userId, indiaToday(now()));
      if (!plan) throw new ApiError(404, 'NO_PLAN', 'You have no plan yet');
      res.json(toPlanDto(plan));
    } catch (err) {
      next(err);
    }
  });

  // GET /plans/:id/grocery-list: only for an approved plan
  router.get('/:id/grocery-list', async (req, res, next) => {
    try {
      const userId = req.user!.sub;
      await assertNotOutOfScope(userId);
      const plan = await findOwnPlan(userId, req.params.id);
      if (plan.status !== 'approved') throw new ApiError(409, 'PLAN_NOT_APPROVED', 'Approve the plan to see its grocery list.');
      if (!plan.grocery) {
        throw new ApiError(409, 'GROCERY_LIST_UNAVAILABLE', 'This plan is too old for a grocery list. Build a new plan.');
      }
      res.json({
        planId: plan._id.toString(),
        weekStart: dayText(plan.weekStart),
        householdSize: plan.grocery.householdSize,
        ...(await loadGroceryList(userId, plan.grocery)),
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /plans/:id/swap: code picks the replacement
  router.post('/:id/swap', async (req, res, next) => {
    try {
      const userId = req.user!.sub;
      const ref = parseBody(swapMealRequestSchema, req.body);
      const moment = now();
      const profile = await loadEligibleProfile(userId);
      const plan = await findOwnPlan(userId, req.params.id);
      if (plan.status === 'approved') throw new ApiError(409, 'PLAN_APPROVED', 'An approved plan cannot be changed.');
      assertNotOver(plan, indiaToday(moment));

      const context = await loadPlannerContext(profile, moment, plan.weekStart);
      assertUpToDate(plan, context, ref);

      const swappedAwayIds = plan.swappedAway.map((s) => s.recipeId.toString());
      const result = swapMeal(toWeekDays(plan), context, ref, swappedAwayIds);
      if (!result.ok) {
        if (result.reason === 'no_meal') throw new ApiError(404, 'MEAL_NOT_FOUND', 'There is no meal on this day and slot');
        if (result.reason === 'treat') throw new ApiError(400, 'TREAT_MEAL', 'A treat meal cannot be swapped');
        throw new ApiError(409, 'NO_ALTERNATIVE', 'We could not find another recipe for this meal.');
      }

      const { warnings, ...numbers } = result.summary;
      plan.days = result.days.map(toDayDocument);
      plan.summary = numbers;
      plan.warnings = [...plan.warnings.filter((text) => !isNumberWarning(text)), ...warnings];
      plan.swappedAway.push({
        date: parseDay(ref.date),
        slot: ref.slot,
        recipeId: new mongoose.Types.ObjectId(result.replacedRecipeId),
      });
      await savePlan(plan);
      res.json(toPlanDto(plan));
    } catch (err) {
      next(err);
    }
  });

  // POST /plans/:id/approve: safe to call twice
  router.post('/:id/approve', async (req, res, next) => {
    try {
      const userId = req.user!.sub;
      parseBody(approvePlanRequestSchema, req.body ?? {});
      const moment = now();
      const profile = await loadEligibleProfile(userId);
      const plan = await findOwnPlan(userId, req.params.id);

      if (plan.status !== 'approved') {
        assertNotOver(plan, indiaToday(moment));
        await assertNoApprovedOverlap(userId, plan.weekStart);
        const context = await loadPlannerContext(profile, moment, plan.weekStart);
        assertUpToDate(plan, context);
        plan.grocery = planGrocery(toWeekDays(plan), context);
        plan.status = 'approved';
        plan.approvedAt = moment;
        await savePlan(plan);
      }
      // After the status, and also on a second call: if this failed the first time, a retry completes it.
      await writeHistory(plan);
      res.json(toPlanDto(plan));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
