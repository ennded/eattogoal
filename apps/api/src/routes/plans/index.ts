import { randomInt } from 'node:crypto';
import { Router } from 'express';
import mongoose, { type HydratedDocument, type Types } from 'mongoose';
import {
  PROTEIN_SHORT_WARNING,
  WEEK_DAYS,
  approvePlanRequestSchema,
  buildWeek,
  createPlanRequestSchema,
  createRng,
  findOutdatedMeals,
  isNumberWarning,
  summarizeWeek,
  swapMeal,
  swapMealRequestSchema,
  type BuiltWeek,
  type CurrentPlanResponse,
  type GroceryPreviewResponse,
  type MealRef,
  type PlanContext,
  type WeekDay,
} from '@eat2goal/shared';
import { MealHistoryModel } from '../../models/MealHistory.js';
import { MealPlanModel, type MealPlanDocument } from '../../models/MealPlan.js';
import { ProfileModel } from '../../models/Profile.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { validateObjectIdParam } from '../../middleware/validateObjectIdParam.js';
import { loadGroceryList, planGrocery } from '../../services/grocery/groceryList.js';
import { loadAllergyNotes } from '../../services/planner/allergyNotes.js';
import { approvedOn, assertNotReplaced, groceryOrderOf, replacedPlanIds, sharesDaysWith } from '../../services/planner/activePlans.js';
import { addDays, dayText, daysBetween, indiaToday, parseDay } from '../../services/planner/planDates.js';
import { loadEligibleProfile, loadPlannerContext, notEligibleError } from '../../services/planner/plannerContext.js';
import { parseBody } from '../admin/validateBody.js';
import { toDayDocument, toPlanDto, toWeekDays } from './planMapping.js';

/** A plan may start today or up to this many days ahead. */
const MAX_DAYS_AHEAD = 7;
/** "Make a cheaper plan" builds up to this many weeks and keeps the cheapest. */
const CHEAPER_TRIES = 3;
/** For a user with an allergy, a week that misses its targets is built again up to this many times in total. */
const SAFE_TRIES = 3;

export interface PlansRouterOptions {
  jwtSecret: string;
  /** The clock. Tests pass a fixed one. */
  now?: () => Date;
}

type PlanDoc = HydratedDocument<MealPlanDocument>;

const planBody = async (userId: string, plan: PlanDoc) => toPlanDto(plan, await loadAllergyNotes(userId, [plan]));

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

const alreadyApproved = () => new ApiError(409, 'PLAN_ALREADY_APPROVED', 'You already approved a plan for these days.');

/** `replaces` is the one approved plan that may be there: the user agreed to replace it. */
async function assertNoApprovedOverlap(userId: string, weekStart: Date, replaces?: Types.ObjectId): Promise<void> {
  if ((await approvedOn(userId, weekStart)).some((id) => !replaces?.equals(id))) throw alreadyApproved();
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
    // The unique index on `replaces`: another draft took over from the same approved plan first.
    if ((err as { code?: number }).code === 11000) throw alreadyApproved();
    if (err instanceof mongoose.Error.VersionError || err instanceof mongoose.Error.DocumentNotFoundError) {
      throw new ApiError(409, 'PLAN_CHANGED', 'The plan was changed at the same time. Load it again and retry.');
    }
    throw err;
  }
}

/**
 * One history row for each recipe meal. Running it again adds nothing. A plan that took over from another one replaces
 * the rows from the day it was approved: earlier days were eaten, so they stay as they are.
 */
async function writeHistory(plan: PlanDoc): Promise<void> {
  const from = plan.replaces ? indiaToday(plan.approvedAt!) : plan.weekStart;
  if (plan.replaces) await MealHistoryModel.deleteMany({ userId: plan.userId, planId: plan.replaces, date: { $gte: from } });
  const operations = plan.days.filter((day) => day.date >= from).flatMap((day) =>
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

/** A draft that is approved after its first day: the days that are over stay as the replaced plan had them. */
async function keepPastDays(plan: PlanDoc, today: Date, context: PlanContext): Promise<void> {
  if (!plan.replaces || plan.weekStart >= today) return;
  const old = await MealPlanModel.findOne({ _id: plan.replaces, userId: plan.userId });
  if (!old) return;
  const oldDays = new Map(toWeekDays(old).map((day) => [day.date, day]));
  const days = toWeekDays(plan).map((day) => (parseDay(day.date) < today ? (oldDays.get(day.date) ?? day) : day));
  const { warnings, ...numbers } = summarizeWeek(days, context.profile);
  plan.days = days.map(toDayDocument);
  plan.summary = numbers;
  plan.warnings = [...plan.warnings.filter((text) => !isNumberWarning(text)), ...warnings];
}

/**
 * What the user has to shop for if this draft is approved today. Approve and the preview both use it, so their totals
 * cannot differ. Changes `plan` in memory (see keepPastDays), it saves nothing.
 */
async function groceryOnApproval(plan: PlanDoc, today: Date, context: PlanContext) {
  await keepPastDays(plan, today, context);
  // In place of another plan: food for days that are over was on that plan's list.
  const shopDays = toWeekDays(plan).filter((day) => !plan.replaces || parseDay(day.date) >= today);
  return { grocery: planGrocery(shopDays, context), firstDay: shopDays[0]?.date ?? dayText(plan.weekStart) };
}

interface CurrentPlan {
  plan: PlanDoc;
  /** A draft that will replace `plan` when the user approves it. */
  pendingDraft: PlanDoc | null;
}

/**
 * The newest plan that covers today, else the next one. A draft on days of an approved plan is left out, and so is a plan
 * that was replaced. If the user asked for a new plan in place of the approved one, that draft comes along.
 */
async function findCurrentPlan(userId: string, today: Date): Promise<CurrentPlan | null> {
  const replaced = await replacedPlanIds(userId);
  const all = await MealPlanModel.find({ userId, _id: { $nin: replaced }, weekStart: { $gt: addDays(today, -WEEK_DAYS) } })
    .sort({ weekStart: 1, createdAt: -1, _id: -1 })
    .select('weekStart status createdAt replaces grocery.householdSize')
    .lean();
  const isPending = (p: (typeof all)[number]) =>
    p.status === 'draft' && p.replaces !== undefined && all.some((a) => a.status === 'approved' && a._id.equals(p.replaces));
  const plans = all.filter((p) => !isPending(p));
  const approved = plans.filter((p) => p.status === 'approved' && p.grocery);
  const usable = plans.filter(
    (p) => p.status === 'approved' || !approved.some((a) => Math.abs(daysBetween(a.weekStart, p.weekStart)) < WEEK_DAYS),
  );
  const covering = usable.filter((p) => p.weekStart <= today).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const chosen = covering[0] ?? usable[0]; // the list is sorted: the first one is the next to start
  const plan = chosen ? await MealPlanModel.findOne({ _id: chosen._id, userId }) : null;
  if (!plan) return null;
  const pendingDraft = await MealPlanModel.findOne({
    userId, status: 'draft', replaces: plan._id, weekStart: { $gt: addDays(today, -WEEK_DAYS) },
  }).sort({ createdAt: -1, _id: -1 });
  return { plan, pendingDraft };
}

/**
 * The day has all its meals and meets its targets, or is "a bit short" on protein inside the agreed limits. Only being
 * over the budget does not make a day unusable: the user is told about it.
 */
const isUsable = (day: WeekDay) =>
  !day.warnings.some((text) => text.startsWith('We could not find a')) &&
  (day.checkPassed || day.warnings.includes(PROTEIN_SHORT_WARNING) || day.failedRules.every((rule) => rule === 'budget'));

const noSafePlan = () =>
  new ApiError(
    409,
    'NO_SAFE_PLAN',
    'The dishes that are safe for your allergies cannot reach your daily targets for a whole week yet. We never relax an allergy rule. You can change your calories or budget and try again, or ask a dietitian for help.',
  );

const failingDays = (days: { checkPassed: boolean }[]) => days.filter((day) => !day.checkPassed).length;

/**
 * A week of low-cost dishes that really costs less than the plan the user sees, and misses its targets on no more days.
 * Cost is compared per person, so a new household size does not count as a saving.
 */
function buildCheaperWeek(shown: PlanDoc | undefined, build: () => { seed: number; week: BuiltWeek }) {
  let best: ReturnType<typeof build> | null = null;
  for (let i = 0; i < CHEAPER_TRIES; i++) {
    const next = build();
    if (!shown) return next;
    if (failingDays(next.week.days) > failingDays(shown.days)) continue;
    if (next.week.averages.costInr < (best?.week ?? shown.summary).averages.costInr) best = next;
  }
  if (!best) throw new ApiError(409, 'NO_CHEAPER_PLAN', 'We could not find a cheaper week that still fits your targets.');
  return best;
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
      const approved = await approvedOn(userId, weekStart);
      // Two approved plans on these days: one draft cannot take over from both.
      if (approved.length > 1 || (approved.length === 1 && !body.replaceApproved)) throw alreadyApproved();
      const current = await findCurrentPlan(userId, today);
      // Also an approved plan that is too old for a grocery list: approving the new one must replace it.
      const replaces = approved[0] ?? (body.replaceApproved && current?.plan.status === 'approved' && Math.abs(daysBetween(current.plan.weekStart, weekStart)) < WEEK_DAYS ? current.plan._id : undefined);

      const context = await loadPlannerContext(profile, moment, weekStart);
      const build = () => {
        const seed = randomInt(2 ** 32);
        const week = buildWeek(
          {
            ...context,
            weekStart: dayText(weekStart),
            pins: profile.pinnedMeals.map((pin) => ({ recipeId: pin.recipeId.toString(), weekday: pin.weekday, slot: pin.slot })),
            treatMealsPerWeek: profile.treatMealsPerWeek ?? 0,
            preferLowCost: body.cheaper === true,
          },
          createRng(seed),
        );
        return { seed, week };
      };
      const makeWeek = () => (body.cheaper ? buildCheaperWeek(current?.pendingDraft ?? current?.plan, build) : build());
      let { seed, week } = makeWeek();
      if (!week.days.some((day) => day.meals.some((meal) => meal.kind === 'recipe'))) {
        throw new ApiError(409, 'NO_RECIPES', 'We could not find recipes that fit your diet, allergies and dislikes.');
      }
      // With an allergy there are fewer dishes. A message is better than a week with missing meals or missed targets.
      if (context.profile.allergens.length > 0) {
        for (let tries = 1; tries < SAFE_TRIES && !week.days.every(isUsable); tries++) ({ seed, week } = makeWeek());
        if (!week.days.every(isUsable)) throw noSafePlan();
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
        builtWith: { ...context.targets, weeklyBudgetInr: context.profile.weeklyBudgetInr },
        ...(replaces ? { replaces } : {}),
      });
      // Only one draft for the same days: older ones go once the new one is saved. `$lt`: of two at once, the last stays.
      await MealPlanModel.deleteMany({ userId, status: 'draft', _id: { $lt: plan._id }, weekStart: sharesDaysWith(weekStart) });
      res.status(201).json(await planBody(userId, plan));
    } catch (err) {
      next(err);
    }
  });

  // GET /plans/current
  router.get('/current', async (req, res, next) => {
    try {
      const userId = req.user!.sub;
      await assertNotOutOfScope(userId);
      const current = await findCurrentPlan(userId, indiaToday(now()));
      if (!current) throw new ApiError(404, 'NO_PLAN', 'You have no plan yet');
      const { plan, pendingDraft } = current;
      const groceryOrder = plan.status === 'approved' ? await groceryOrderOf(userId, plan._id) : undefined;
      const notes = await loadAllergyNotes(userId, pendingDraft ? [plan, pendingDraft] : [plan]);
      const body: CurrentPlanResponse = {
        ...toPlanDto(plan, notes),
        ...(pendingDraft ? { pendingDraft: toPlanDto(pendingDraft, notes) } : {}),
        ...(groceryOrder ? { groceryOrder } : {}),
      };
      res.json(body);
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
      await assertNotReplaced(plan._id);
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

  // GET /plans/:id/grocery-preview: the grocery total of a draft, to compare before approving. Read only.
  router.get('/:id/grocery-preview', async (req, res, next) => {
    try {
      const userId = req.user!.sub;
      const moment = now();
      const today = indiaToday(moment);
      const profile = await loadEligibleProfile(userId);
      const plan = await findOwnPlan(userId, req.params.id);
      if (plan.status === 'approved') throw new ApiError(409, 'PLAN_APPROVED', 'This plan is approved. Load its grocery list.');
      assertNotOver(plan, today);
      const context = await loadPlannerContext(profile, moment, plan.weekStart);
      assertUpToDate(plan, context);
      const { grocery, firstDay } = await groceryOnApproval(plan, today, context);
      const { totalCostInr, hasEstimates, unpricedCount } = await loadGroceryList(userId, grocery);
      const body: GroceryPreviewResponse = {
        planId: plan._id.toString(),
        firstDay,
        householdSize: grocery.householdSize,
        totalCostInr,
        hasEstimates,
        unpricedCount,
      };
      res.json(body);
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
      const weekDays = toWeekDays(plan);
      const noAlternative = () => new ApiError(409, 'NO_ALTERNATIVE', 'We could not find another recipe for this meal.');
      const result = swapMeal(weekDays, context, ref, swappedAwayIds);
      if (!result.ok) {
        if (result.reason === 'no_meal') throw new ApiError(404, 'MEAL_NOT_FOUND', 'There is no meal on this day and slot');
        if (result.reason === 'treat') throw new ApiError(400, 'TREAT_MEAL', 'A treat meal cannot be swapped');
        throw noAlternative();
      }

      // With an allergy, a swap may not turn a good day into one that misses its targets. A meal that is not safe any more
      // may always be swapped.
      const before = weekDays.find((d) => d.date === ref.date)!;
      const after = result.days.find((d) => d.date === ref.date)!;
      if (context.profile.allergens.length > 0 && isUsable(before) && !isUsable(after) && findOutdatedMeals(weekDays, context).length === 0) {
        throw noAlternative();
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
      res.json(await planBody(userId, plan));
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
        const today = indiaToday(moment);
        await assertNoApprovedOverlap(userId, plan.weekStart, plan.replaces);
        const context = await loadPlannerContext(profile, moment, plan.weekStart);
        assertUpToDate(plan, context);
        plan.grocery = (await groceryOnApproval(plan, today, context)).grocery;
        plan.status = 'approved';
        plan.approvedAt = moment;
        // One write: from here this plan and its grocery list are active, and the one it replaces is not.
        await savePlan(plan);
      } else {
        await assertNotReplaced(plan._id);
      }
      // After the status, and also on a second call: if this failed the first time, a retry completes it.
      await writeHistory(plan);
      res.json(await planBody(userId, plan));
    } catch (err) {
      next(err);
    }
  });

  // DELETE /plans/:id: "Keep my old plan". Drafts only, an approved plan can never be deleted.
  router.delete('/:id', async (req, res, next) => {
    try {
      const plan = await findOwnPlan(req.user!.sub, req.params.id);
      const { deletedCount } = await MealPlanModel.deleteOne({ _id: plan._id, userId: plan.userId, status: 'draft' });
      if (deletedCount === 0) throw new ApiError(409, 'PLAN_APPROVED', 'An approved plan cannot be deleted.');
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
