import { Router } from 'express';
import { Types } from 'mongoose';
import {
  changeDish,
  dishOptions,
  findOutdatedMeals,
  planDishRequestSchema,
  planDishesQuerySchema,
  removeDish,
  swapMeal,
  swapMealRequestSchema,
  undoPlanRequestSchema,
  worseMisses,
  type ChangeResult,
  type ChangedPlanResponse,
  type DishOption,
  type MealRef,
  type PlanContext,
  type PlanDish,
  type PlanDishesResponse,
  type SwapResult,
  type WeekDay,
} from '@eat2goal/shared';
import { ApiError } from '../../middleware/errorHandler.js';
import { validateObjectIdParam } from '../../middleware/validateObjectIdParam.js';
import type { SwappedAway } from '../../models/MealPlan.js';
import { indiaToday, parseDay } from '../../services/planner/planDates.js';
import { loadEligibleProfile, loadPlannerContext } from '../../services/planner/plannerContext.js';
import { parseBody } from '../admin/validateBody.js';
import {
  applyKeptDays,
  assertNotOver,
  assertUpToDate,
  findOwnPlan,
  groceryPreview,
  isUsable,
  loadKeptDays,
  planBody,
  savePlan,
  setNumbers,
  type KeptDays,
  type PlanDoc,
} from './planHelpers.js';
import { toDayDocument, toWeekDays } from './planMapping.js';

// Changing one dish of a draft: swap, add, remove and undo. Each one saves the day, the totals and the undo note in ONE write.

/** Most dishes in one answer of GET /plans/:id/dishes. */
const MAX_DISHES = 20;

interface Opened {
  plan: PlanDoc;
  kept: KeptDays;
  context: PlanContext;
}

const refusals: Record<string, () => ApiError> = {
  no_meal: () => new ApiError(404, 'MEAL_NOT_FOUND', 'There is no meal on this day and slot'),
  treat: () => new ApiError(400, 'TREAT_MEAL', 'A treat meal cannot be swapped'),
  no_option: () => new ApiError(409, 'NO_ALTERNATIVE', 'We could not find another recipe for this meal.'),
  allergen: () => new ApiError(409, 'DISH_BLOCKED', 'This dish is not safe for your allergy.'),
  diet: () => new ApiError(409, 'DISH_BLOCKED', 'This dish does not fit your diet.'),
  avoided_ingredient: () => new ApiError(409, 'DISH_BLOCKED', 'This dish has something you avoid.'),
  never: () => new ApiError(409, 'DISH_BLOCKED', 'You asked us never to show this dish.'),
  in_meal: () => new ApiError(409, 'DISH_IN_MEAL', 'This dish is already in this meal.'),
  meal_full: () => new ApiError(409, 'MEAL_FULL', 'You cannot add more dishes to this meal.'),
};
const refusal = (reason: string) =>
  refusals[reason]?.() ?? new ApiError(409, 'DISH_BLOCKED', 'This dish cannot be chosen here.');

function toDish({ recipe, fitted, blocked, day, belowFloor, tooMuchSoya }: DishOption, before: WeekDay, { profile, targets }: PlanContext): PlanDish {
  const { homeMeasure, kcal, protein, carbs, fat, costInr } = fitted;
  return {
    recipeId: recipe.id,
    name: recipe.name,
    homeMeasure, kcal, protein, carbs, fat, costInr,
    ...(recipe.leaveOut?.length ? { leaveOut: recipe.leaveOut } : {}),
    ...(blocked
      ? { blocked: { reason: blocked, ...(blocked === 'allergen' ? { allergens: recipe.allergens.filter((a) => profile.allergens.includes(a)) } : {}) } }
      : {}),
    after: day.totals,
    misses: worseMisses(before, day, targets),
    belowFloor,
    tooMuchSoya,
  };
}

export function addChangeRoutes(router: Router, now: () => Date): void {
  router.param('id', validateObjectIdParam);

  /** Loads a draft that may be changed on this day. `skip`: the dish that goes away may be the one that does not fit. */
  async function openDraft(userId: string, planId: string, moment: Date, ref?: MealRef & { addedRecipeId?: string }, mayBeOutdated = false): Promise<Opened> {
    const profile = await loadEligibleProfile(userId);
    const plan = await findOwnPlan(userId, planId);
    if (plan.status === 'approved') throw new ApiError(409, 'PLAN_APPROVED', 'An approved plan cannot be changed.');
    const today = indiaToday(moment);
    assertNotOver(plan, today);
    const kept = await loadKeptDays(plan, today);
    const context = await loadPlannerContext(profile, moment, plan.weekStart);
    applyKeptDays(plan, kept, context.profile);
    if (ref && kept.has(ref.date)) throw new ApiError(409, 'DAY_LOCKED', 'This day stays as it is in your approved plan.');
    if (!mayBeOutdated) assertUpToDate(plan, context, kept, ref);
    return { plan, kept, context };
  }

  /** Saves the changed week and answers with the plan and its grocery total. If anything fails, nothing is changed. */
  async function saveChange(
    userId: string,
    { plan, kept, context }: Opened,
    moment: Date,
    ref: MealRef,
    result: Extract<ChangeResult | SwapResult, { ok: true }>,
    isSwap: boolean,
  ): Promise<ChangedPlanResponse> {
    const before = toWeekDays(plan);
    const old = before.find((d) => d.date === ref.date)!;
    const { averages, estimatedGroceryCostInr, newMealCount, treatCount } = plan.summary;
    const { kcal, protein, carbs, fat, costInr, treatKcal } = averages;
    const swappedAway: SwappedAway[] = plan.swappedAway.map(({ date, slot, recipeId }) => ({ date, slot, recipeId }));
    const at = { date: parseDay(ref.date), slot: ref.slot };
    const swappedIn = isSwap ? result.days.find((d) => d.date === ref.date)!.meals.find((m) => m.slot === ref.slot && m.kind === 'recipe' && !m.isAdded) : undefined;
    // No Undo when it would bring back a dish that does not fit the user any more.
    const canUndo = findOutdatedMeals([old], context).length === 0;
    const undoId = new Types.ObjectId();

    plan.lastChange = canUndo
      ? {
          _id: undoId,
          day: toDayDocument(old),
          summary: { averages: { kcal, protein, carbs, fat, costInr, treatKcal }, estimatedGroceryCostInr, newMealCount, treatCount },
          warnings: [...plan.warnings],
          swappedAway,
          ...(swappedIn ? { swappedIn: { ...at, recipeId: new Types.ObjectId(swappedIn.recipeId!) } } : {}),
        }
      : undefined;
    plan.days = result.days.map(toDayDocument);
    setNumbers(plan, result.summary);
    if (result.replacedRecipeId) plan.swappedAway.push({ ...at, recipeId: new Types.ObjectId(result.replacedRecipeId) });
    const preview = await groceryPreview(userId, plan, kept, moment, context);
    await savePlan(plan);
    return { ...(await planBody(userId, plan)), ...(canUndo ? { undoId: undoId.toString() } : {}), groceryPreview: preview };
  }

  // GET /plans/:id/dishes: what may go in this meal, with the day's totals before and after. Read only.
  router.get('/:id/dishes', async (req, res, next) => {
    try {
      const { date, slot, change, q } = parseBody(planDishesQuerySchema, req.query);
      const { plan, kept, context } = await openDraft(req.user!.sub, req.params.id, now(), { date, slot });
      if (change === 'add') assertUpToDate(plan, context, kept);
      const days = toWeekDays(plan);
      const before = days.find((d) => d.date === date);
      if (!before) throw refusal('no_meal');
      const words = (q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
      const found = context.recipes.filter((r) => words.every((word) => r.name.toLowerCase().includes(word)));
      // Without a search only dishes that can be chosen. A search also finds the others, and says why they are blocked.
      const options = dishOptions(days, context, { date, slot }, change, found).filter((o) => words.length > 0 || !o.blocked);
      const body: PlanDishesResponse = { before: before.totals, dishes: options.slice(0, MAX_DISHES).map((o) => toDish(o, before, context)) };
      res.json(body);
    } catch (err) {
      next(err);
    }
  });

  // POST /plans/:id/swap: code picks the replacement, or the user did (recipeId)
  router.post('/:id/swap', async (req, res, next) => {
    try {
      const userId = req.user!.sub;
      const { recipeId, ...ref } = parseBody(swapMealRequestSchema, req.body);
      const moment = now();
      const opened = await openDraft(userId, req.params.id, moment, ref);
      const { plan, context } = opened;
      const weekDays = toWeekDays(plan);
      // Dishes that were swapped away, and dishes that were taken back with Undo: the next tap offers something else.
      const seen = [...plan.swappedAway, ...(plan.passedOver ?? [])].map((s) => s.recipeId.toString());
      const result = recipeId ? changeDish(weekDays, context, ref, recipeId, 'swap') : swapMeal(weekDays, context, ref, seen);
      if (!result.ok) throw refusal(result.reason);

      // With an allergy, a one-tap swap may not turn a good day into one that misses its targets. A meal that is not safe
      // any more may always be swapped. A dish the user picked from the list had its warning there.
      const before = weekDays.find((d) => d.date === ref.date)!;
      const after = result.days.find((d) => d.date === ref.date)!;
      if (!recipeId && context.profile.allergens.length > 0 && isUsable(before) && !isUsable(after) && findOutdatedMeals(weekDays, context).length === 0) {
        throw refusal('no_option');
      }
      res.json(await saveChange(userId, opened, moment, ref, result, true));
    } catch (err) {
      next(err);
    }
  });

  // POST /plans/:id/dishes: adds a dish the user picked to a meal
  router.post('/:id/dishes', async (req, res, next) => {
    try {
      const userId = req.user!.sub;
      const { recipeId, ...ref } = parseBody(planDishRequestSchema, req.body);
      const moment = now();
      // An added dish does not take anything away, so every dish of the plan has to fit.
      const opened = await openDraft(userId, req.params.id, moment, ref, true);
      assertUpToDate(opened.plan, opened.context, opened.kept);
      const result = changeDish(toWeekDays(opened.plan), opened.context, ref, recipeId, 'add');
      if (!result.ok) throw refusal(result.reason);
      res.json(await saveChange(userId, opened, moment, ref, result, false));
    } catch (err) {
      next(err);
    }
  });

  // POST /plans/:id/dishes/remove: takes out a dish the user added
  router.post('/:id/dishes/remove', async (req, res, next) => {
    try {
      const userId = req.user!.sub;
      const { recipeId, ...ref } = parseBody(planDishRequestSchema, req.body);
      const moment = now();
      const opened = await openDraft(userId, req.params.id, moment, { ...ref, addedRecipeId: recipeId });
      const result = removeDish(toWeekDays(opened.plan), opened.context, ref, recipeId);
      if (!result.ok) throw refusal(result.reason);
      res.json(await saveChange(userId, opened, moment, ref, result, false));
    } catch (err) {
      next(err);
    }
  });

  // POST /plans/:id/undo: puts the day, the totals and the notes back exactly as they were before the last change
  router.post('/:id/undo', async (req, res, next) => {
    try {
      const userId = req.user!.sub;
      const { undoId } = parseBody(undoPlanRequestSchema, req.body);
      const moment = now();
      const { plan, kept, context } = await openDraft(userId, req.params.id, moment, undefined, true);
      const last = plan.toObject().lastChange;
      if (!last || last._id.toString() !== undoId.toLowerCase()) throw new ApiError(409, 'UNDO_GONE', 'This change can no longer be undone.');
      const [day] = toWeekDays({ days: [last.day] });
      if (findOutdatedMeals([day!], context).length > 0) {
        throw new ApiError(409, 'UNDO_NOT_SAFE', 'The dish before this one no longer fits your allergies or diet, so we kept the new one.');
      }
      plan.days = toWeekDays(plan).map((d) => toDayDocument(d.date === day!.date ? day! : d));
      plan.summary = last.summary;
      plan.warnings = [...last.warnings];
      plan.swappedAway = [...last.swappedAway];
      if (last.swappedIn) plan.passedOver = [...(plan.passedOver ?? []), last.swappedIn];
      plan.lastChange = undefined;
      applyKeptDays(plan, kept, context.profile); // midnight may have passed since the change
      assertUpToDate(plan, context, kept);
      const preview = await groceryPreview(userId, plan, kept, moment, context);
      await savePlan(plan);
      const body: ChangedPlanResponse = { ...(await planBody(userId, plan)), groceryPreview: preview };
      res.json(body);
    } catch (err) {
      next(err);
    }
  });
}
