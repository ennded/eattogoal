import { randomInt } from 'node:crypto';
import { Router } from 'express';
import { Types } from 'mongoose';
import {
  WEEK_DAYS,
  WEEK_SEEDS,
  approvePlanRequestSchema,
  createPlanRequestSchema,
  wantedLine,
  type CreatePlanRequest,
  type CurrentPlanResponse,
  type MakeWeekResult,
  type PlanResponse,
  type WeekContext,
} from '@eat2goal/shared';
import { MealPlanModel } from '../../models/MealPlan.js';
import { PantryModel } from '../../models/Pantry.js';
import { RecipeFeedbackModel } from '../../models/RecipeFeedback.js';
import { UserModel } from '../../models/User.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { validateObjectIdParam } from '../../middleware/validateObjectIdParam.js';
import { loadFoodNames } from '../../services/profile/wantedFoods.js';
import { isAccountBlocked } from '../../services/account/blocked.js';
import { loadShop } from '../../services/grocery/groceryList.js';
import { loadAllergyNotes } from '../../services/planner/allergyNotes.js';
import { approvedOn, assertNotReplaced, groceryOrderOf, replacedPlanIds, sharesDaysWith } from '../../services/planner/activePlans.js';
import { addDays, dayText, daysBetween, indiaToday, parseDay } from '../../services/planner/planDates.js';
import { readProfile } from '../../services/profile/profileStore.js';
import { sealBuiltWith, sealWantedNotes } from '../../services/planner/builtWith.js';
import { assertWeightLossIsSafe, loadEligibleProfile, loadPlannerContext } from '../../services/planner/plannerContext.js';
import type { PlanRunner } from '../../services/planner/planRunner.js';
import { parseBody } from '../admin/validateBody.js';
import { addChangeRoutes } from './changes.js';
import { writeHistory } from './planHistory.js';
import {
  alreadyApproved,
  applyKeptDays,
  assertNotOutOfScope,
  assertNotOver,
  assertUpToDate,
  findOwnPlan,
  groceryListBody,
  groceryOnApproval,
  groceryPreview,
  loadKeptDays,
  planBody,
  restOfTodayNeeds,
  savePlan,
  withRetired,
  type PlanDoc,
} from './planHelpers.js';
import { toDayDocument, toDayDto, toPlanDto, toWeekDays } from './planMapping.js';

/** A plan may start today or up to this many days ahead. */
const MAX_DAYS_AHEAD = 7;

export interface PlansRouterOptions {
  jwtSecret: string;
  planner: PlanRunner;
  /** The clock. Tests pass a fixed one. */
  now?: () => Date;
}

/** `replaces` is the one approved plan that may be there: the user agreed to replace it. */
async function assertNoApprovedOverlap(userId: string, weekStart: Date, replaces?: Types.ObjectId): Promise<void> {
  if ((await approvedOn(userId, weekStart)).some((id) => !replaces?.equals(id))) throw alreadyApproved();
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

const noSafePlan = () =>
  new ApiError(
    409,
    'NO_SAFE_PLAN',
    'The dishes that are safe for your allergies cannot reach your daily targets for a whole week yet. We never relax an allergy rule. You can change your calories or budget and try again, or ask a dietitian for help.',
  );

const notMade: Record<Extract<MakeWeekResult, { ok: false }>['reason'], () => ApiError> = {
  no_recipes: () => new ApiError(409, 'NO_RECIPES', 'We could not find recipes that fit your diet, allergies and dislikes.'),
  no_safe_plan: noSafePlan,
  no_cheaper_plan: () => new ApiError(409, 'NO_CHEAPER_PLAN', 'We could not find a cheaper week that still fits your targets.'),
};

const answersChanged = () =>
  new ApiError(409, 'ANSWERS_CHANGED', 'Your answers, food at home or plan changed while we made your week. Nothing was saved. Please try again.');

/**
 * What a new plan depends on and the user can change while it is made: the profile (with allergies and budget), the food at
 * home, "never show this dish" and the approved plans. Only compared, never logged or saved.
 */
async function answersNow(userId: string): Promise<string> {
  const [profile, pantry, never, approved] = await Promise.all([
    readProfile(userId),
    PantryModel.findOne({ userId }).select('items countedAt').lean(),
    RecipeFeedbackModel.find({ userId, rating: 'never' }).sort({ _id: 1 }).select('recipeId').lean(),
    MealPlanModel.find({ userId, status: 'approved' }).sort({ _id: 1 }).select('_id').lean(),
  ]);
  return JSON.stringify([profile, pantry, never, approved]);
}

/** The account can be deleted while its plan is made. Then nothing may be saved for it. */
async function assertAccountExists(userId: string): Promise<void> {
  if ((await isAccountBlocked(userId)) || !(await UserModel.exists({ _id: userId }))) throw new ApiError(401, 'UNAUTHORIZED', 'This account was deleted');
}

export function createPlansRouter({ jwtSecret, planner, now = () => new Date() }: PlansRouterOptions): Router {
  const router = Router();
  router.use(requireAuth(jwtSecret));
  router.param('id', validateObjectIdParam);
  addChangeRoutes(router, now);

  /** Makes and saves a draft. Throws an ApiError, and saves nothing, when that is not possible. */
  async function createPlan(userId: string, body: CreatePlanRequest): Promise<PlanResponse> {
    const moment = now();
    // Read first: a change after this is noticed before the plan is saved.
    const before = await answersNow(userId);
    const today = indiaToday(moment);
    const current = await findCurrentPlan(userId, today);
    const active = current?.plan.status === 'approved' && (current.plan.grocery || body.replaceApproved) ? current.plan : null;
    const keepsToday = active !== null && (active.weekStart <= today || (await loadKeptDays(active, today)).size > 0);
    const weekStart = body.weekStart ? parseDay(body.weekStart) : keepsToday ? addDays(today, 1) : today;
    if (weekStart < today || weekStart > addDays(today, MAX_DAYS_AHEAD)) {
      throw new ApiError(400, 'INVALID_WEEK_START', `weekStart must be today or up to ${MAX_DAYS_AHEAD} days ahead`);
    }

    const profile = await loadEligibleProfile(userId);
    assertWeightLossIsSafe(profile);
    if (keepsToday && !body.replaceApproved && !body.weekStart) throw alreadyApproved();
    if (keepsToday && body.replaceApproved && weekStart <= today) {
      throw new ApiError(400, 'INVALID_WEEK_START', "Today's meals stay as they are: the new plan starts tomorrow or later");
    }
    const approved = await approvedOn(userId, weekStart);
    // Two approved plans on these days: one draft cannot take over from both.
    if (approved.length > 1 || (approved.length === 1 && !body.replaceApproved)) throw alreadyApproved();
    // The approved plan ends today and another one is approved for the next days: there is nothing left to replace.
    if (approved[0] && active && !approved[0].equals(active._id)) throw alreadyApproved();
    // Also an approved plan that is too old for a grocery list, or that ends today: approving the new one must replace it.
    const replaces = approved[0] ?? (body.replaceApproved && current?.plan.status === 'approved' && Math.abs(daysBetween(current.plan.weekStart, weekStart)) <= WEEK_DAYS ? current.plan._id : undefined);

    const context = await loadPlannerContext(profile, moment, weekStart);
    const weekContext: WeekContext = {
      ...context,
      // Own dishes, and dishes only the user may choose, are never picked by the planner. Here they are not even sent to it.
      recipes: context.recipes.filter((r) => !r.isOwn && !r.byHandOnly),
      weekStart: dayText(weekStart),
      pins: profile.pinnedMeals.map((pin) => ({ recipeId: pin.recipeId.toString(), weekday: pin.weekday, slot: pin.slot })),
      treatMealsPerWeek: profile.treatMealsPerWeek ?? 0,
      preferLowCost: body.cheaper === true,
    };
    const { weeklyBudgetInr } = context.profile;
    const rest = await restOfTodayNeeds({ userId: profile.userId, weekStart, replaces }, moment, context);
    const shown = body.cheaper ? (current?.pendingDraft ?? current?.plan) : undefined;
    const shownDays = shown ? toWeekDays(shown) : [];
    const sources = await withRetired(shownDays.flatMap((d) => d.meals), context);
    const shop = await loadShop(userId, [...Object.keys(context.foods), ...Object.keys(sources.foods)]);

    // The slow part, in its own thread.
    const made = await planner.run({
      context: weekContext,
      seeds: Array.from({ length: WEEK_SEEDS }, () => randomInt(2 ** 32)),
      ...(shown ? { shown: { days: shownDays, recipes: sources.recipes } } : {}),
      rest,
      foods: sources.foods,
      shop: { pantry: shop.pantry, items: shop.items },
    });
    await assertAccountExists(userId);
    if ((await answersNow(userId)) !== before) throw answersChanged();
    if (!made.ok) throw notMade[made.reason]();
    const { seed, week, listInr } = made;

    // The own dishes of the plan before this one. Also what an older draft left out: making the week again must not hide it.
    const older = [current?.pendingDraft, current?.plan].filter((old) => old != null);
    const ownDishesLeftOut = [
      ...new Set(
        older.flatMap((old) => [
          ...old.days.flatMap((day) => day.meals.filter((m) => m.isOwn).map((m) => m.name)),
          ...(old.status === 'draft' ? (old.ownDishesLeftOut ?? []) : []),
        ]),
      ),
    ];

    const names = await loadFoodNames((made.wanted ?? []).map((w) => w.foodId));
    const wantedNotes = (made.wanted ?? []).flatMap((w) => wantedLine(names.get(w.foodId) ?? 'One food', w) ?? []);

    const _id = new Types.ObjectId();
    const plan = await MealPlanModel.create({
      _id,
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
      builtWith: sealBuiltWith({ _id, userId: profile.userId }, { ...context.targets, weeklyBudgetInr }),
      groceryAtBuild: { totalInr: listInr, budgetInr: weeklyBudgetInr },
      ...(replaces ? { replaces } : {}),
      ...(ownDishesLeftOut.length > 0 ? { ownDishesLeftOut } : {}),
      ...(wantedNotes.length > 0 ? { wantedNotes: sealWantedNotes({ _id, userId: profile.userId }, wantedNotes) } : {}),
    });
    // Only one draft for the same days: older ones go once the new one is saved. `$lt`: of two at once, the last stays.
    await MealPlanModel.deleteMany({ userId, status: 'draft', _id: { $lt: plan._id }, weekStart: sharesDaysWith(weekStart) });
    return planBody(userId, plan);
  }

  /** The plan that is being made for each user. */
  const running = new Map<string, { request: string; plan: Promise<PlanResponse> }>();

  // POST /plans: builds a draft week. A first plan starts today. When an approved plan covers today, the new one starts
  // tomorrow, so today's meals do not change. One at a time for each user: a second tap gets the plan of the first one.
  router.post('/', async (req, res, next) => {
    try {
      const userId = req.user!.sub;
      const body = parseBody(createPlanRequestSchema, req.body ?? {});
      const request = JSON.stringify([body.weekStart ?? null, body.replaceApproved === true, body.cheaper === true]);
      let mine = running.get(userId);
      if (mine && mine.request !== request) throw new ApiError(409, 'PLAN_RUNNING', 'We are still making your other plan. Please wait a moment.');
      if (!mine) {
        // The place is free again before anyone gets the answer, also after an error: "Try again" starts a new plan.
        mine = { request, plan: createPlan(userId, body).finally(() => running.delete(userId)) };
        running.set(userId, mine);
      }
      res.status(201).json(await mine.plan);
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
      const today = indiaToday(now());
      if (pendingDraft && pendingDraft.weekStart <= today) {
        // Show what approving it now would give: today and the days before stay as they are.
        const profile = await readProfile(userId, []);
        const { householdSize = 1, weeklyBudgetInr = 0 } = profile ?? {};
        applyKeptDays(pendingDraft, await loadKeptDays(pendingDraft, today), { householdSize, weeklyBudgetInr, budgetByList: true });
      }
      const keptToday = plan.status === 'approved' && plan.weekStart > today ? (await loadKeptDays(plan, today)).get(dayText(today)) : undefined;
      const todayDay = keptToday && toDayDocument(keptToday.day);
      const groceryOrder = plan.status === 'approved' ? await groceryOrderOf(userId, plan._id) : undefined;
      const notes = await loadAllergyNotes(userId, [plan, ...(pendingDraft ? [pendingDraft] : []), ...(todayDay ? [{ days: [todayDay] }] : [])]);
      const body: CurrentPlanResponse = {
        ...toPlanDto(plan, notes),
        ...(pendingDraft ? { pendingDraft: toPlanDto(pendingDraft, notes) } : {}),
        ...(todayDay ? { today: toDayDto(todayDay, keptToday.builtWith, notes) } : {}),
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
      res.json(await groceryListBody(userId, plan, plan.grocery, now()));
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
      const kept = await loadKeptDays(plan, today);
      applyKeptDays(plan, kept, context.profile);
      assertUpToDate(plan, context, kept);
      res.json(await groceryPreview(userId, plan, kept, moment, context));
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
        assertWeightLossIsSafe(profile);
        assertNotOver(plan, indiaToday(moment));
        const today = indiaToday(moment);
        await assertNoApprovedOverlap(userId, plan.weekStart, plan.replaces);
        const context = await loadPlannerContext(profile, moment, plan.weekStart);
        const kept = await loadKeptDays(plan, today);
        applyKeptDays(plan, kept, context.profile);
        assertUpToDate(plan, context, kept);
        plan.grocery = (await groceryOnApproval(plan, kept, moment, context)).grocery;
        plan.lastChange = undefined;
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
