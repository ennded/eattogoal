import { Router } from 'express';
import { Types } from 'mongoose';
import {
  alsoBuy,
  changeDish,
  dishOptions,
  findOutdatedMeals,
  isPlainFruit,
  isUsable,
  mealName,
  mealTypeSchema,
  planDishRequestSchema,
  planDishesQuerySchema,
  removeDish,
  removeDishRequestSchema,
  removeSide,
  swapMeal,
  swapMealRequestSchema,
  undoPlanRequestSchema,
  wholeFruitFor,
  worseMisses,
  type ChangeResult,
  type ChangedPlanResponse,
  type DishOption,
  type MealRef,
  type MealType,
  type PlanContext,
  type PlanDish,
  type PlanDishesResponse,
  type SwapResult,
  type WeekDay,
} from '@eat2goal/shared';
import { ApiError } from '../../middleware/errorHandler.js';
import { validateObjectIdParam } from '../../middleware/validateObjectIdParam.js';
import type { PlanGrocery, SwappedAway } from '../../models/MealPlan.js';
import { OwnDishModel } from '../../models/OwnDish.js';
import type { IProfile } from '../../models/Profile.js';
import { changeGrocery, loadGroceryList } from '../../services/grocery/groceryList.js';
import { assertNoOpenOrder, assertNotReplaced } from '../../services/planner/activePlans.js';
import { loadAllergyNotes, noteKey } from '../../services/planner/allergyNotes.js';
import { dayText, indiaToday, mealIsAhead, parseDay } from '../../services/planner/planDates.js';
import { loadEligibleProfile, loadPlannerContext } from '../../services/planner/plannerContext.js';
import { parseBody } from '../admin/validateBody.js';
import {
  applyKeptDays,
  assertNotOver,
  assertUpToDate,
  findOwnPlan,
  groceryListBody,
  groceryPreview,
  loadKeptDays,
  planBody,
  savePlan,
  setNumbers,
  withRetired,
  type KeptDays,
  type PlanDoc,
} from './planHelpers.js';
import { updateHistoryDay } from './planHistory.js';
import { toDayDocument, toDayDto, toWeekDays } from './planMapping.js';

// Changing one dish: swap, add, remove and undo. On a draft any day, on an approved plan from tomorrow on, and today only a
// dish or side that is not safe any more. Each change saves the day, the totals, the grocery amounts and the undo note in ONE write.

/** Most dishes in one answer of GET /plans/:id/dishes. */
const MAX_DISHES = 20;

interface Opened {
  plan: PlanDoc;
  kept: KeptDays;
  context: PlanContext;
  /** The days as the user sees them. Today comes first when it is a day of the plan before this one. */
  days: WeekDay[];
  /** Days that can never change. Their dishes are not checked: they do not stop a change of another day. */
  locked: { has(date: string): boolean };
  /** An unsafe dish of today: the other meals of the day stay exactly as they are. */
  isToday: boolean;
  /** Today is a day of the plan before this one, so it is saved in `keptDay`. */
  isKeptDay: boolean;
}

interface Wanted {
  /** The meal that changes. Not given for Undo. */
  ref?: MealRef;
  change: 'swap' | 'add' | 'remove' | 'undo';
  /** The added dish to remove. */
  recipeId?: string;
  /** The side to remove. Only one that does not fit the user's allergies or diet. */
  foodId?: string;
}

const dayLocked = () => new ApiError(409, 'DAY_LOCKED', 'This day stays as it is in your approved plan.');
const tooOldToChange = () =>
  new ApiError(409, 'PLAN_TOO_OLD', 'This plan was approved before meals could be changed. Make a new plan to change your meals.');

const refusals: Record<string, () => ApiError> = {
  no_meal: () => new ApiError(404, 'MEAL_NOT_FOUND', 'There is no meal on this day and slot'),
  treat: () => new ApiError(400, 'TREAT_MEAL', 'A treat meal cannot be swapped'),
  no_option: () => new ApiError(409, 'NO_ALTERNATIVE', 'We could not find another recipe for this meal.'),
  allergen: () => new ApiError(409, 'DISH_BLOCKED', 'This dish is not safe for your allergy.'),
  diet: () => new ApiError(409, 'DISH_BLOCKED', 'This dish does not fit your diet.'),
  avoided_ingredient: () => new ApiError(409, 'DISH_BLOCKED', 'This dish has something you avoid.'),
  never: () => new ApiError(409, 'DISH_BLOCKED', 'You asked us never to show this dish.'),
  in_meal: () => new ApiError(409, 'DISH_IN_MEAL', 'This dish is already in this meal.'),
  same_dish: () => new ApiError(409, 'DISH_IN_WEEK', 'Another version of this dish is already in this week.'),
  drink_slot: () => new ApiError(409, 'DISH_BLOCKED', 'Drinks go with breakfast or a snack only.'),
  juice_limit: () => new ApiError(409, 'DISH_BLOCKED', 'At most one glass of fruit juice a day.'),
  meal_full: () => new ApiError(409, 'MEAL_FULL', 'You cannot add more dishes to this meal.'),
};
const refusal = (reason: string) =>
  refusals[reason]?.() ?? new ApiError(409, 'DISH_BLOCKED', 'This dish cannot be chosen here.');

/** The plain fruit to suggest in place of a juice, when this user may have it in this meal. */
function wholeFruitOf({ recipe }: DishOption, days: WeekDay[], context: PlanContext, ref: MealRef, change: 'swap' | 'add'): PlanDish['wholeFruit'] {
  const name = wholeFruitFor(recipe, context.foods);
  const fruit = name && context.recipes.find((r) => isPlainFruit(r, context.foods) && context.foods[r.ingredients[0]!.foodId]!.name === name);
  const option = fruit ? dishOptions(days, context, ref, change, [fruit])[0] : undefined;
  return option && !option.blocked ? { recipeId: option.recipe.id, name: option.recipe.name } : undefined;
}

function toDish({ recipe, fitted, blocked, day, belowFloor, tooMuchSoya }: DishOption, before: WeekDay, { profile, targets }: PlanContext, wholeFruit?: PlanDish['wholeFruit']): PlanDish {
  const { homeMeasure, kcal, protein, carbs, fat, costInr } = fitted;
  return {
    recipeId: recipe.id,
    name: mealName(recipe, fitted.portion),
    ...(recipe.isOwn ? { isOwn: true } : {}),
    homeMeasure, kcal, protein, carbs, fat, costInr,
    ...(recipe.leaveOut?.length ? { leaveOut: recipe.leaveOut } : {}),
    ...(blocked
      ? { blocked: { reason: blocked, ...(blocked === 'allergen' ? { allergens: recipe.allergens.filter((a) => profile.allergens.includes(a)) } : {}) } }
      : {}),
    after: day.totals,
    misses: worseMisses(before, day, targets),
    belowFloor,
    tooMuchSoya,
    ...(wholeFruit ? { wholeFruit } : {}),
  };
}

export function addChangeRoutes(router: Router, now: () => Date): void {
  router.param('id', validateObjectIdParam);

  /** True when the screen shows the red warning on this food: it does not fit the user's allergies or diet. */
  async function hasAlert(userId: string, day: WeekDay, meal: WeekDay['meals'][number] | undefined): Promise<boolean> {
    if (!meal) return false;
    const note = (await loadAllergyNotes(userId, [{ days: [toDayDocument({ ...day, meals: [meal] })] }])).get(noteKey(meal));
    return Boolean(note?.allergyAlert || note?.dietAlert);
  }

  /** Loads a plan that may be changed on this day. */
  async function openPlan(userId: string, planId: string, moment: Date, wanted: Wanted): Promise<Opened> {
    const profile = await loadEligibleProfile(userId);
    const plan = await findOwnPlan(userId, planId);
    assertNotOver(plan, indiaToday(moment));
    const opened = await (plan.status === 'approved' ? openApproved(userId, plan, profile, moment, wanted) : openDraft(plan, profile, moment, wanted));
    if (wanted.foodId && !opened.isToday) {
      const day = opened.days.find((d) => d.date === wanted.ref!.date);
      const side = day?.meals.find((m) => m.kind === 'side' && m.slot === wanted.ref!.slot && m.recipeId === wanted.foodId);
      if (!side) throw refusal('no_meal');
      if (!(await hasAlert(userId, day!, side))) throw new ApiError(409, 'SIDE_FITS', 'This side fits you, so it stays in your plan.');
    }
    return opened;
  }

  /** Other dishes may not fit either. Taking an unsafe side out only makes the plan safer, so they never stop that. */
  const needsAllToFit = (wanted: Wanted) => wanted.change !== 'undo' && !wanted.foodId;

  /** The dish that goes away may be the one that does not fit. An added dish takes nothing away, so then every dish has to fit. */
  const goesAway = ({ ref, change, recipeId }: Wanted) => {
    if (!ref || change === 'add') return undefined;
    return change === 'remove' ? { ...ref, addedRecipeId: recipeId } : ref;
  };

  async function openDraft(plan: PlanDoc, profile: IProfile, moment: Date, wanted: Wanted): Promise<Opened> {
    const kept = await loadKeptDays(plan, indiaToday(moment));
    const context = await loadPlannerContext(profile, moment, plan.weekStart);
    applyKeptDays(plan, kept, context.profile);
    if (wanted.ref && kept.has(wanted.ref.date)) throw dayLocked();
    if (needsAllToFit(wanted)) assertUpToDate(plan, context, kept, goesAway(wanted));
    return { plan, kept, context, days: toWeekDays(plan), locked: kept, isToday: false, isKeptDay: false };
  }

  async function openApproved(userId: string, plan: PlanDoc, profile: IProfile, moment: Date, wanted: Wanted): Promise<Opened> {
    await assertNotReplaced(plan._id);
    if (!plan.grocery?.byMeal?.length) throw tooOldToChange();
    await assertNoOpenOrder(userId, moment);
    const today = indiaToday(moment);
    const todayText = dayText(today);
    const locked = { has: (date: string) => date <= todayText };
    const days = toWeekDays(plan);
    const { ref } = wanted;

    if (ref?.date !== todayText) {
      if (ref && locked.has(ref.date)) throw dayLocked();
      const context = await loadPlannerContext(profile, moment, plan.weekStart);
      if (needsAllToFit(wanted)) assertUpToDate(plan, context, locked, goesAway(wanted));
      return { plan, kept: new Map(), context, days, locked, isToday: false, isKeptDay: false };
    }

    const isKeptDay = plan.weekStart > today;
    const day = isKeptDay ? (await loadKeptDays(plan, today)).get(todayText)?.day : days.find((d) => d.date === todayText);
    if (!day) throw refusal('no_meal');
    const dish = day.meals.find((m) =>
      wanted.foodId
        ? m.slot === ref.slot && m.kind === 'side' && m.recipeId === wanted.foodId
        : m.slot === ref.slot && m.kind === 'recipe' && (wanted.change === 'remove' ? m.isAdded && m.recipeId === wanted.recipeId : wanted.change === 'swap' && !m.isAdded),
    );
    if (!(await hasAlert(userId, day, dish))) throw dayLocked();
    const context: PlanContext = await loadPlannerContext(profile, moment, isKeptDay ? today : plan.weekStart);
    // The fruit of a meal that is over was eaten, so it stays.
    context.fruitStaysIn = mealTypeSchema.options.filter((slot) => !mealIsAhead(slot, moment));
    return { plan, kept: new Map(), context, days: isKeptDay ? [day, ...days] : days, locked, isToday: true, isKeptDay };
  }

  /** The grocery amounts of an approved plan after a day changed. A meal of today that is over was cooked: it stays. */
  async function groceryAfter({ plan, context, isToday, isKeptDay }: Opened, before: WeekDay, after: WeekDay, moment: Date): Promise<PlanGrocery> {
    const saved = plan.toObject().grocery!;
    const mealsOf = (day: WeekDay, slot: MealType) => day.meals.filter((m) => m.slot === slot).map((m) => [m.recipeId, m.portion, m.sides ?? []]);
    const slots = mealTypeSchema.options.filter(
      (slot) => JSON.stringify(mealsOf(before, slot)) !== JSON.stringify(mealsOf(after, slot)) && (!isToday || mealIsAhead(slot, moment)),
    );
    return {
      ...changeGrocery(saved, after, slots, await withRetired(after.meals, context)),
      atApproval: saved.atApproval ?? saved.needs,
      version: (saved.version ?? 0) + 1,
      ...(isKeptDay && slots.length > 0 ? { restOfDay: parseDay(after.date) } : {}),
    };
  }

  /** The new grocery list of an approved plan, and what someone who already shopped still has to buy. */
  async function groceryAnswer(userId: string, plan: PlanDoc, grocery: PlanGrocery, budgetInr: number, moment: Date, shopped?: PlanGrocery): Promise<Pick<ChangedPlanResponse, 'groceryPreview' | 'groceryList' | 'alsoBuy'>> {
    const groceryList = await groceryListBody(userId, plan, grocery, moment);
    // After a check of the food at home, what was bought before is in those amounts: the list from the approval is history.
    const lists = shopped ? [shopped, ...(groceryList.mealsLeftOnly ? [] : [{ householdSize: grocery.householdSize, needs: grocery.atApproval! }])] : [];
    const before = await Promise.all(lists.map((g) => loadGroceryList(userId, g, moment, plan.approvedAt)));
    const { planId, householdSize, restOfDay, totalCostInr, hasEstimates, unpricedCount, prices } = groceryList;
    return {
      groceryPreview: { planId, householdSize, ...(restOfDay ? { restOfDay } : {}), totalCostInr, hasEstimates, unpricedCount, prices, firstDay: restOfDay ?? groceryList.weekStart, budgetInr },
      groceryList,
      ...(shopped ? { alsoBuy: alsoBuy(groceryList.items, ...before.map((list) => list.items)) } : {}),
    };
  }

  /** An own dish may have been edited or deleted on another phone while the day was worked out. */
  async function assertDishesAreThere(userId: string, before: WeekDay, after: WeekDay): Promise<void> {
    const had = new Set(before.meals.map((m) => m.recipeId));
    const added = after.meals.filter((m) => m.isOwn && !had.has(m.recipeId)).map((m) => m.recipeId!);
    for (const _id of added) if (!(await OwnDishModel.exists({ _id, userId, hidden: { $ne: true } }))) throw refusal('no_dish');
  }

  /** Saves the changed week and answers with the plan and its grocery total. If anything fails, nothing is changed. */
  async function saveChange(
    userId: string,
    opened: Opened,
    moment: Date,
    ref: MealRef,
    result: Extract<ChangeResult | SwapResult, { ok: true }>,
    kind: 'swap' | 'dish' | 'unsafe_side',
  ): Promise<ChangedPlanResponse> {
    const { plan, kept, context, isKeptDay } = opened;
    const old = opened.days.find((d) => d.date === ref.date)!;
    const changed = result.days.find((d) => d.date === ref.date)!;
    const approved = plan.status === 'approved';
    const { averages, estimatedGroceryCostInr, newMealCount, treatCount } = plan.summary;
    const { kcal, protein, carbs, fat, costInr, treatKcal } = averages;
    const swappedAway: SwappedAway[] = plan.swappedAway.map(({ date, slot, recipeId }) => ({ date, slot, recipeId }));
    const at = { date: parseDay(ref.date), slot: ref.slot };
    const swappedIn = kind === 'swap' ? changed.meals.find((m) => m.slot === ref.slot && m.kind === 'recipe' && !m.isAdded) : undefined;
    // No Undo when it would bring back a dish that does not fit the user any more.
    const canUndo = kind !== 'unsafe_side' && !opened.isToday && findOutdatedMeals([old], context).length === 0;
    const undoId = new Types.ObjectId();
    const groceryBefore = approved ? plan.toObject().grocery! : undefined;
    const grocery = approved ? await groceryAfter(opened, old, changed, moment) : undefined;

    plan.lastChange = canUndo
      ? {
          _id: undoId,
          day: toDayDocument(old),
          summary: { averages: { kcal, protein, carbs, fat, costInr, treatKcal }, estimatedGroceryCostInr, newMealCount, treatCount },
          warnings: [...plan.warnings],
          swappedAway,
          ...(swappedIn ? { swappedIn: { ...at, recipeId: new Types.ObjectId(swappedIn.recipeId!) } } : {}),
          ...(groceryBefore ? { grocery: groceryBefore } : {}),
        }
      : undefined;
    if (isKeptDay) {
      plan.keptDay = toDayDocument(changed);
    } else {
      plan.days = result.days.map(toDayDocument);
      setNumbers(plan, result.summary);
    }
    if (result.replacedRecipeId) plan.swappedAway.push({ ...at, recipeId: new Types.ObjectId(result.replacedRecipeId) });
    if (grocery) plan.grocery = grocery;
    const answer = grocery ? await groceryAnswer(userId, plan, grocery, context.profile.weeklyBudgetInr, moment, groceryBefore) : { groceryPreview: await groceryPreview(userId, plan, kept, moment, await withRetired(result.days.flatMap((d) => d.meals), context)) };
    // An order may have started while the new dish was worked out.
    if (approved) await assertNoOpenOrder(userId, moment);
    await assertDishesAreThere(userId, old, changed);
    await savePlan(plan);
    if (approved) await updateHistoryDay(plan, toDayDocument(changed));

    const day = toDayDocument(changed);
    return {
      ...(await planBody(userId, plan)),
      ...(canUndo ? { undoId: undoId.toString() } : {}),
      ...answer,
      ...(isKeptDay ? { today: toDayDto(day, (await loadKeptDays(plan, day.date)).get(ref.date)?.builtWith, await loadAllergyNotes(userId, [{ days: [day] }])) } : {}),
    };
  }

  // GET /plans/:id/dishes: what may go in this meal, or one dish (recipeId), with the day's totals before and after. Read only.
  router.get('/:id/dishes', async (req, res, next) => {
    try {
      const { date, slot, change, q, recipeId, portion } = parseBody(planDishesQuerySchema, req.query);
      const { days, context } = await openPlan(req.user!.sub, req.params.id, now(), { ref: { date, slot }, change });
      const before = days.find((d) => d.date === date);
      if (!before) throw refusal('no_meal');
      const words = (q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
      const found = context.recipes.filter((r) => (!recipeId || r.id === recipeId.toLowerCase()) && words.every((word) => r.name.toLowerCase().includes(word)));
      // Without a search only dishes that can be chosen. A search also finds the others, and says why they are blocked.
      const options = dishOptions(days, context, { date, slot }, change, found, portion).filter((o) => words.length > 0 || recipeId || !o.blocked);
      const body: PlanDishesResponse = { before: before.totals, dishes: options.slice(0, MAX_DISHES).map((o) => toDish(o, before, context, wholeFruitOf(o, days, context, { date, slot }, change))) };
      res.json(body);
    } catch (err) {
      next(err);
    }
  });

  // POST /plans/:id/swap: code picks the replacement, or the user did (recipeId)
  router.post('/:id/swap', async (req, res, next) => {
    try {
      const userId = req.user!.sub;
      const { recipeId, portion, ...ref } = parseBody(swapMealRequestSchema, req.body);
      const moment = now();
      const opened = await openPlan(userId, req.params.id, moment, { ref, change: 'swap' });
      const { plan, context, days: weekDays, isToday } = opened;
      // Dishes that were swapped away, and dishes that were taken back with Undo: the next tap offers something else.
      const seen = [...plan.swappedAway, ...(plan.passedOver ?? [])].map((s) => s.recipeId.toString());
      const result = recipeId ? changeDish(weekDays, context, ref, recipeId, 'swap', portion) : swapMeal(weekDays, context, ref, seen, isToday);
      if (!result.ok) throw refusal(result.reason);

      // With an allergy, a one-tap swap may not turn a good day into one that misses its targets. A meal that is not safe
      // any more may always be swapped. A dish the user picked from the list had its warning there.
      const before = weekDays.find((d) => d.date === ref.date)!;
      const after = result.days.find((d) => d.date === ref.date)!;
      if (!recipeId && context.profile.allergens.length > 0 && isUsable(before) && !isUsable(after) && findOutdatedMeals([before], context).length === 0) {
        throw refusal('no_option');
      }
      res.json(await saveChange(userId, opened, moment, ref, result, 'swap'));
    } catch (err) {
      next(err);
    }
  });

  // POST /plans/:id/dishes: adds a dish the user picked to a meal
  router.post('/:id/dishes', async (req, res, next) => {
    try {
      const userId = req.user!.sub;
      const { recipeId, portion, ...ref } = parseBody(planDishRequestSchema, req.body);
      const moment = now();
      const opened = await openPlan(userId, req.params.id, moment, { ref, change: 'add' });
      const result = changeDish(opened.days, opened.context, ref, recipeId, 'add', portion);
      if (!result.ok) throw refusal(result.reason);
      res.json(await saveChange(userId, opened, moment, ref, result, 'dish'));
    } catch (err) {
      next(err);
    }
  });

  // POST /plans/:id/dishes/remove: takes out a dish the user added, or a side that is not safe for the user any more
  router.post('/:id/dishes/remove', async (req, res, next) => {
    try {
      const userId = req.user!.sub;
      const { date, slot, ...target } = parseBody(removeDishRequestSchema, req.body);
      const ref = { date, slot };
      const moment = now();
      const opened = await openPlan(userId, req.params.id, moment, { ref, change: 'remove', ...target });
      const isSide = 'foodId' in target;
      const result = isSide ? removeSide(opened.days, opened.context, ref, target.foodId) : removeDish(opened.days, opened.context, ref, target.recipeId);
      if (!result.ok) throw refusal(result.reason);
      res.json(await saveChange(userId, opened, moment, ref, result, isSide ? 'unsafe_side' : 'dish'));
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
      const { plan, kept, context, locked } = await openPlan(userId, req.params.id, moment, { change: 'undo' });
      const last = plan.toObject().lastChange;
      if (!last || last._id.toString() !== undoId.toLowerCase()) throw new ApiError(409, 'UNDO_GONE', 'This change can no longer be undone.');
      const [day] = toWeekDays({ days: [last.day] });
      // Midnight has passed since the change of an approved plan: that day is fixed now.
      if (plan.status === 'approved' && locked.has(day!.date)) throw dayLocked();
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
      assertUpToDate(plan, context, locked);
      const approved = plan.status === 'approved';
      if (approved) {
        // The amounts are exactly the old ones. Only the version goes up: a cart preview made in between is old too.
        const { version = 0, atApproval } = plan.toObject().grocery!;
        plan.grocery = { ...last.grocery!, atApproval, version: version + 1 };
      }
      const answer = approved ? await groceryAnswer(userId, plan, plan.toObject().grocery!, context.profile.weeklyBudgetInr, moment) : { groceryPreview: await groceryPreview(userId, plan, kept, moment, context) };
      if (approved) await assertNoOpenOrder(userId, moment);
      await savePlan(plan);
      if (approved) await updateHistoryDay(plan, toDayDocument(day!));
      const body: ChangedPlanResponse = { ...(await planBody(userId, plan)), ...answer };
      res.json(body);
    } catch (err) {
      next(err);
    }
  });
}
