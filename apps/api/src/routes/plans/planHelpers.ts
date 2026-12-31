import mongoose, { type HydratedDocument } from 'mongoose';
import {
  PROTEIN_SHORT_WARNING,
  WEEK_DAYS,
  findOutdatedMeals,
  isNumberWarning,
  mealNeeds,
  shownFoodName,
  summarizeWeek,
  type FoodGrams,
  type GroceryListResponse,
  type GroceryPreviewResponse,
  type MealRef,
  type PlanBuiltWith,
  type PlanContext,
  type WeekDay,
  type WeekSummary,
} from '@eat2goal/shared';
import { ApiError } from '../../middleware/errorHandler.js';
import { FoodModel } from '../../models/Food.js';
import { MealPlanModel, type MealPlanDocument, type PlanDayDocument, type PlanGrocery } from '../../models/MealPlan.js';
import { ProfileModel } from '../../models/Profile.js';
import { RecipeModel } from '../../models/Recipe.js';
import { loadGroceryList, planGrocery, type GrocerySources } from '../../services/grocery/groceryList.js';
import { loadAllergyNotes, noteKey } from '../../services/planner/allergyNotes.js';
import { addDays, dayText, indiaToday, mealIsAhead, parseDay } from '../../services/planner/planDates.js';
import { notEligibleError } from '../../services/planner/plannerContext.js';
import { toDayDocument, toPlanDto, toWeekDays } from './planMapping.js';

// Shared by the plan routes (index.ts) and the routes that change one dish (changes.ts).

export type PlanDoc = HydratedDocument<MealPlanDocument>;

export const planBody = async (userId: string, plan: PlanDoc) => toPlanDto(plan, await loadAllergyNotes(userId, [plan]));

/** The user id is always part of the query, so another user's plan looks the same as no plan. */
export async function findOwnPlan(userId: string, planId: string): Promise<PlanDoc> {
  const plan = await MealPlanModel.findOne({ _id: planId, userId });
  if (!plan) throw new ApiError(404, 'NOT_FOUND', 'Plan not found');
  return plan;
}

/** Someone who is out of scope gets the doctor message, never a plan (also not an older one). */
export async function assertNotOutOfScope(userId: string): Promise<void> {
  if (await ProfileModel.exists({ userId, healthEligible: false })) throw notEligibleError();
}

export const alreadyApproved = () => new ApiError(409, 'PLAN_ALREADY_APPROVED', 'You already approved a plan for these days.');

export function assertNotOver(plan: PlanDoc, today: Date): void {
  if (addDays(plan.weekStart, WEEK_DAYS) <= today) throw new ApiError(409, 'PLAN_EXPIRED', 'This plan is over. Build a new plan.');
}

/** Days of the plan before are not checked: the user is told about them, but a new plan does not change them. */
export function assertUpToDate(plan: PlanDoc, context: PlanContext, kept: { has(date: string): boolean }, skip?: MealRef & { addedRecipeId?: string }): void {
  if (findOutdatedMeals(toWeekDays(plan).filter((day) => !kept.has(day.date)), context, skip).length > 0) {
    throw new ApiError(409, 'PLAN_OUTDATED', 'Some meals no longer fit your profile. Build a new plan.');
  }
}

/** Saves only if nobody changed the plan since it was read (see optimisticConcurrency on the model). */
export async function savePlan(plan: PlanDoc): Promise<void> {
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
 * The day has all its meals and meets its targets, or is "a bit short" on protein inside the agreed limits. Only being
 * over the budget does not make a day unusable: the user is told about it.
 */
export const isUsable = (day: WeekDay) =>
  !day.warnings.some((text) => text.startsWith('We could not find a')) &&
  (day.checkPassed || day.warnings.includes(PROTEIN_SHORT_WARNING) || day.failedRules.every((rule) => rule === 'budget'));

export function setNumbers(plan: PlanDoc, { warnings, ...numbers }: WeekSummary): void {
  plan.summary = numbers;
  plan.warnings = [...plan.warnings.filter((text) => !isNumberWarning(text)), ...warnings];
}

/** Days up to today that belong to the approved plan before this one, by date. */
export type KeptDays = ReadonlyMap<string, { day: WeekDay; builtWith?: PlanBuiltWith }>;

/**
 * A plan that takes over from another one never changes today or the days before: those meals come from the plan that was
 * active then. It may have been replaced more than once, so this looks back until today is found.
 */
export async function loadKeptDays(plan: Pick<MealPlanDocument, 'userId' | 'weekStart' | 'replaces' | 'keptDay'>, today: Date): Promise<KeptDays> {
  const kept = new Map<string, { day: WeekDay; builtWith?: PlanBuiltWith }>();
  // A swapped day is saved on the plan that was active when it was swapped: the newest one counts.
  const swapped = new Map<string, WeekDay>();
  const addSwapped = (day?: PlanDayDocument) => {
    if (day && !swapped.has(dayText(day.date))) swapped.set(dayText(day.date), toWeekDays({ days: [day] })[0]!);
  };
  addSwapped(plan.keptDay);
  const from = plan.weekStart < today ? plan.weekStart : today;
  let next = plan.replaces;
  while (next && !kept.has(dayText(from))) {
    const old: Pick<MealPlanDocument, 'days' | 'builtWith' | 'replaces' | 'weekStart' | 'keptDay'> | null = await MealPlanModel.findOne({ _id: next, userId: plan.userId }).lean();
    if (!old) break;
    addSwapped(old.keptDay);
    for (const day of toWeekDays(old)) {
      const date = parseDay(day.date);
      if (date >= from && date <= today && !kept.has(day.date)) kept.set(day.date, { day: swapped.get(day.date) ?? day, ...(old.builtWith ? { builtWith: old.builtWith } : {}) });
    }
    next = old.replaces;
  }
  return kept;
}

/** Puts the kept days in a plan that started before it was approved. Changes `plan` in memory only. */
export function applyKeptDays(plan: PlanDoc, kept: KeptDays, profile: { householdSize: number; weeklyBudgetInr: number; budgetByList?: boolean }): void {
  const now = toWeekDays(plan);
  if (!now.some((day) => kept.has(day.date))) return;
  const days = now.map((day) => kept.get(day.date)?.day ?? day);
  plan.days = days.map(toDayDocument);
  setNumbers(plan, summarizeWeek(days, profile));
}

/** Recipes that were retired since are still in the plan, so their food still counts. */
export async function withRetired<T extends GrocerySources>(meals: WeekDay['meals'], context: T): Promise<T | (Omit<T, 'recipes' | 'foods'> & Pick<GrocerySources, 'recipes' | 'foods'>)> {
  const known = new Set(context.recipes.map((r) => r.id));
  const missing = meals.flatMap((m) => (m.kind === 'recipe' && !known.has(m.recipeId!) ? [m.recipeId!] : []));
  if (missing.length === 0) return context;
  const retired = await RecipeModel.find({ _id: { $in: missing } }).lean();
  const foods = await FoodModel.find({ _id: { $in: retired.flatMap((r) => r.ingredients.map((i) => i.foodId)) } }).lean();
  return {
    ...context,
    recipes: [
      ...context.recipes,
      ...retired.map((r) => ({ id: r._id.toString(), ingredients: r.ingredients.map((i) => ({ foodId: i.foodId.toString(), rawGrams: i.rawGrams })) })),
    ],
    foods: { ...Object.fromEntries(foods.map((f) => [f._id.toString(), { name: shownFoodName(f), ...(f.ediblePart ? { ediblePart: f.ediblePart } : {}) }])), ...context.foods },
  };
}

/** The meals of today that are still to come, without a dish that is not safe for the user, and what they are made of. */
async function restOfToday(userId: string, today: WeekDay, moment: Date, context: GrocerySources): Promise<{ day: WeekDay; sources: GrocerySources }> {
  const ahead = today.meals.filter((meal) => meal.kind !== 'treat' && mealIsAhead(meal.slot, moment));
  const notes = await loadAllergyNotes(userId, [{ days: [toDayDocument({ ...today, meals: ahead })] }]);
  const sources = await withRetired(ahead, context);
  const ids = new Set([...sources.recipes, ...(context.sides ?? [])].map((r) => r.id));
  const meals = ahead.filter((meal) => {
    const note = notes.get(noteKey(meal));
    return ids.has(meal.recipeId!) && !note?.allergyAlert && !note?.dietAlert;
  });
  return { day: { ...today, meals }, sources };
}

/**
 * What is still needed for today's meals of the plan that a new one takes over from. It is on the new list too (see
 * `groceryOnApproval`), so it counts when a new week is fitted to the budget.
 */
export async function restOfTodayNeeds(plan: Pick<MealPlanDocument, 'userId' | 'weekStart' | 'replaces'>, moment: Date, context: PlanContext): Promise<FoodGrams[]> {
  const today = indiaToday(moment);
  const keptToday = plan.replaces && (await loadKeptDays(plan, today)).get(dayText(today))?.day;
  if (!keptToday) return [];
  const { day, sources } = await restOfToday(plan.userId.toString(), keptToday, moment, context);
  return mealNeeds(day.meals, { recipes: sources.recipes, sides: context.sides ?? [], mealSides: sources.mealSides, foods: sources.foods }, context.profile.householdSize);
}

/** What a grocery list needs to know. */
export type ListContext = GrocerySources & { profile: { householdSize: number; weeklyBudgetInr: number } };

/**
 * What the user has to shop for if this draft is approved now. Approve, the preview and every change use it, so their
 * totals cannot differ. In place of another plan, food for days that are over was on that plan's list. Today's meals stay
 * as they are in that plan, so what is left of them is on the new list. Saves nothing.
 */
export async function groceryOnApproval(plan: PlanDoc, kept: KeptDays, moment: Date, context: ListContext): Promise<{ grocery: PlanGrocery; firstDay: string }> {
  const days = toWeekDays(plan);
  const today = dayText(indiaToday(moment));
  const { householdSize } = context.profile;
  if (!plan.replaces) return { grocery: planGrocery(days, context, householdSize), firstDay: days[0]?.date ?? dayText(plan.weekStart) };

  const keptToday = kept.get(today)?.day;
  const shopDays = days.filter((day) => day.date > today || (day.date === today && !keptToday));
  if (!keptToday) return { grocery: planGrocery(shopDays, context, householdSize), firstDay: shopDays[0]?.date ?? today };
  const rest = await restOfToday(plan.userId.toString(), keptToday, moment, context);
  if (rest.day.meals.length === 0) return { grocery: planGrocery(shopDays, context, householdSize), firstDay: shopDays[0]?.date ?? today };
  return {
    grocery: { ...planGrocery([rest.day, ...shopDays], rest.sources, householdSize), restOfDay: parseDay(today) },
    firstDay: today,
  };
}

export async function groceryPreview(userId: string, plan: PlanDoc, kept: KeptDays, moment: Date, context: ListContext): Promise<GroceryPreviewResponse> {
  const { grocery, firstDay } = await groceryOnApproval(plan, kept, moment, context);
  const { totalCostInr, hasEstimates, unpricedCount } = await loadGroceryList(userId, grocery);
  return {
    planId: plan._id.toString(),
    firstDay,
    householdSize: grocery.householdSize,
    ...(grocery.restOfDay ? { restOfDay: dayText(grocery.restOfDay) } : {}),
    totalCostInr,
    hasEstimates,
    unpricedCount,
    budgetInr: context.profile.weeklyBudgetInr,
  };
}

/** GET /plans/:id/grocery-list, and what a change of an approved plan answers. */
export async function groceryListBody(userId: string, plan: PlanDoc, grocery: PlanGrocery): Promise<GroceryListResponse> {
  return {
    planId: plan._id.toString(),
    weekStart: dayText(plan.weekStart),
    householdSize: grocery.householdSize,
    ...(grocery.restOfDay ? { restOfDay: dayText(grocery.restOfDay) } : {}),
    ...(await loadGroceryList(userId, grocery, plan.approvedAt)),
  };
}
