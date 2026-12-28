import {
  MAX_PANTRY_GRAMS,
  groceryListResponseSchema,
  groceryPreviewResponseSchema,
  pantryEstimateResponseSchema,
  pantryResponseSchema,
  type GroceryLineResponse,
  type GroceryListResponse,
  type GroceryPreviewResponse,
  type PantryEstimateResponse,
  type PantryResponse,
  type PlanResponse,
} from '@eat2goal/shared';
import { ApiError, NetworkError, apiRequest, waitProblem } from './api';
import { formatRs } from './budgetRules';
import { formatNumber } from './format';
import { dateLabel } from './planDates';

/** GET /plans/:id/grocery-list. The plan must be approved. */
export function fetchGroceryList(planId: string): Promise<GroceryListResponse> {
  return apiRequest(`/plans/${planId}/grocery-list`, groceryListResponseSchema);
}

/** GET /plans/:id/grocery-preview: the total a draft would have if it was approved now. */
export function fetchGroceryPreview(draftId: string): Promise<GroceryPreviewResponse> {
  return apiRequest(`/plans/${draftId}/grocery-preview`, groceryPreviewResponseSchema);
}

/** GET /pantry. The API leaves out foods that were deleted. */
export function fetchPantry(): Promise<PantryResponse> {
  return apiRequest('/pantry', pantryResponseSchema);
}

const sameFood = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Loads the pantry fresh, keeps every other food, sets these (0 removes one), then sends PUT /pantry,
 * which replaces the whole list.
 *
 * UNKNOWN_FOOD: a food was deleted between our GET and PUT. GET leaves deleted foods out, so one more
 * GET and PUT fixes it. If it fails again, the food being saved is the deleted one: the error goes to the user.
 */
async function writeAmounts(changes: { foodId: string; grams: number }[], retried = false): Promise<PantryResponse> {
  const pantry = await fetchPantry();
  const others = pantry.items.filter((i) => !changes.some((c) => sameFood(i.foodId, c.foodId))).map((i) => ({ foodId: i.foodId, grams: i.grams }));
  const items = [...others, ...changes.filter((c) => c.grams > 0)];
  try {
    return await apiRequest('/pantry', pantryResponseSchema, { method: 'PUT', body: { items } });
  } catch (err) {
    if (!retried && err instanceof ApiError && err.code === 'UNKNOWN_FOOD') return writeAmounts(changes, true);
    throw err;
  }
}

// Saves run one at a time: PUT replaces the whole pantry, so two saves at once could undo each other.
let queue: Promise<unknown> = Promise.resolve();

/** Sets how many raw grams of some foods are at home, in one save. Waits for any save that is still running. */
export function setPantryAmounts(changes: { foodId: string; grams: number }[]): Promise<PantryResponse> {
  const run = queue.then(() => writeAmounts(changes));
  queue = run.catch(() => undefined);
  return run;
}

/** GET /pantry/estimate: what should be left at home now. */
export function fetchEstimate(): Promise<PantryEstimateResponse> {
  return apiRequest('/pantry/estimate', pantryEstimateResponseSchema);
}

/** Saves the amounts the user checked. The time of the estimate goes with them, so sending it twice counts nothing twice. */
export function confirmPantry(asOf: string, items: { foodId: string; grams: number }[]): Promise<PantryResponse> {
  const run = queue.then(() => apiRequest('/pantry/confirm', pantryResponseSchema, { method: 'PUT', body: { asOf, items } }));
  queue = run.catch(() => undefined);
  return run;
}

/** The same for one food. */
export const setPantryAmount = (foodId: string, grams: number): Promise<PantryResponse> => setPantryAmounts([{ foodId, grams }]);

// ---------------------------------------------------------------------------------------------
// Amounts
// ---------------------------------------------------------------------------------------------

const round1 = (n: number) => Math.round(n * 10) / 10;

/** 750 -> "750 g", 1000 -> "1 kg", 1250 -> "1.25 kg". */
export function formatGrams(grams: number): string {
  // Rounded first, so 999.6 g shows as "1 kg", never "1,000 g".
  if (Math.round(grams) >= 1000) return `${(grams / 1000).toLocaleString('en-IN', { maximumFractionDigits: 2 })} kg`;
  return `${formatNumber(grams)} g`;
}

/** "2 × 500 g + 200 g". */
export function packsText(line: GroceryLineResponse): string {
  return line.packs.map((p) => (p.count > 1 ? `${p.count} × ${p.label}` : p.label)).join(' + ');
}

export type AmountUnit = 'g' | 'kg';

/** The unit the amount field starts in: kg when the food is shown in kg. */
export const unitFor = (grams: number): AmountUnit => (grams >= 1000 ? 'kg' : 'g');

/** A number for the amount field, in its unit, without trailing zeros. */
export function amountText(grams: number, unit: AmountUnit): string {
  const value = unit === 'kg' ? grams / 1000 : grams;
  return String(Math.round(value * 1000) / 1000);
}

export type AmountCheck = { ok: true; grams: number } | { ok: false; message: string };

/** The amount the user typed, as raw grams. Only a plain positive number, or 0 to remove the food. */
export function parseAmount(input: string, unit: AmountUnit): AmountCheck {
  const value = input.trim();
  if (value === '') return { ok: false, message: 'Enter how much you have, or 0 if you have none.' };
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(value)) return { ok: false, message: 'Enter a number, like 250 or 1.5.' };
  const grams = round1(Number(value) * (unit === 'kg' ? 1000 : 1));
  if (Number(value) > 0 && grams <= 0) return { ok: false, message: 'That amount is too small.' };
  if (grams > MAX_PANTRY_GRAMS) return { ok: false, message: `Enter ${formatGrams(MAX_PANTRY_GRAMS)} or less.` };
  return { ok: true, grams };
}

// ---------------------------------------------------------------------------------------------
// Budget
// ---------------------------------------------------------------------------------------------

export interface BudgetLine {
  text: string;
  over: boolean;
}

const itemsWithoutPrice = (n: number) => (n === 1 ? '1 item has no price yet' : `${n} items have no price yet`);

/** "N items have no price yet, so the real total will be higher." Null when every item has a price. */
export function unpricedText(count: number): string | null {
  return count > 0 ? `${itemsWithoutPrice(count)}, so the real total will be higher.` : null;
}

/**
 * The total against the weekly budget. "Within budget" is said only when every price is real and known.
 * Over budget is said plainly, without alarm. Null when there is no budget.
 */
export function budgetLine(list: GroceryListResponse, budgetInr: number | null | undefined): BudgetLine | null {
  if (budgetInr == null || budgetInr <= 0) return null;
  const total = Math.round(list.totalCostInr);
  const over = total > budgetInr;
  const unsure = list.hasEstimates || list.unpricedCount > 0;
  const difference = formatRs(total - budgetInr);
  let text: string;
  if (!unsure) text = over ? `${difference} over your ${formatRs(budgetInr)} budget` : `Within your ${formatRs(budgetInr)} budget`;
  else if (over) text = `About ${formatRs(total)}, about ${difference} more than your ${formatRs(budgetInr)} budget`;
  else text = `About ${formatRs(total)} of your ${formatRs(budgetInr)} budget`;
  if (list.unpricedCount > 0) text += `. ${itemsWithoutPrice(list.unpricedCount)}`;
  return { text, over };
}

/** Whole rupees the groceries cost above the weekly budget. 0: inside it, or there is no budget. */
export const overBudgetInr = (totalInr: number, budgetInr: number | null | undefined): number =>
  budgetInr != null && budgetInr > 0 ? Math.max(0, Math.round(totalInr) - budgetInr) : 0;

/**
 * This draft is still as it was made, and it was over the budget then: the planner looked for a cheaper week and found none.
 * So its total is the lowest one we found. Not after a swap, or when prices or food at home changed.
 */
export function isLowestFound(plan: Pick<PlanResponse, 'status' | 'groceryAtBuild'>, totalInr: number, budgetInr: number): boolean {
  const built = plan.groceryAtBuild;
  return plan.status === 'draft' && built !== undefined && built.budgetInr === budgetInr && Math.round(built.totalInr) > budgetInr && Math.round(built.totalInr) === Math.round(totalInr);
}

const MAX_TOP_ITEMS = 3;
const WEEK_DAYS = 7;
/** A pack this many times bigger than what is missing is "much bigger". */
const BIG_PACK_TIMES = 2;

/** The food ids of the items to buy that add the most to the total. Items at home or without a price are never in it. */
export function topCostIds(items: GroceryLineResponse[]): string[] {
  return items
    .filter((line) => line.toBuyGrams > 0 && (line.costInr ?? 0) > 0)
    .sort((a, b) => b.costInr! - a.costInr!)
    .slice(0, MAX_TOP_ITEMS)
    .map((line) => line.foodId);
}

/** Oil, ghee, atta: the pack is much bigger than what the week needs, and the food keeps longer than a week. */
export function lastsBeyondWeek(line: GroceryLineResponse): boolean {
  return line.toBuyGrams > 0 && line.packGrams >= BIG_PACK_TIMES * line.toBuyGrams && (line.shelfLifeDays ?? 0) > WEEK_DAYS;
}

/**
 * The groceries are over budget only because shops sell full packs: the plan's food cost is within budget, and so are the
 * grams still to buy at shop prices. Without the second check a price difference could be blamed on packs.
 */
export function overOnlyByPacks(list: GroceryListResponse, foodCostInr: number, budgetInr: number): boolean {
  return Math.round(list.totalCostInr) > budgetInr && Math.round(foodCostInr) <= budgetInr && Math.round(list.usedCostInr) <= budgetInr;
}

/** The grocery totals of the approved plan and of the waiting draft, in plain sentences. */
export function compareTotals(old: GroceryListResponse, next: GroceryPreviewResponse): string[] {
  const oldTotal = Math.round(old.totalCostInr);
  const newTotal = Math.round(next.totalCostInr);
  const lines = [`Old grocery list: about ${formatRs(oldTotal)} (estimated)`, `New grocery list: about ${formatRs(newTotal)} (estimated)`];
  if (newTotal < oldTotal) lines.push(`The new total is about ${formatRs(oldTotal - newTotal)} lower.`);
  else if (newTotal === oldTotal) lines.push('The new total is not lower. It is about the same.');
  else lines.push(`The new total is not lower. It is about ${formatRs(newTotal - oldTotal)} higher.`);
  if (old.weekStart !== next.firstDay) {
    lines.push(`The old list starts on ${dateLabel(old.weekStart)}, the new one on ${dateLabel(next.firstDay)}, so they cover different days.`);
  }
  if (old.mealsLeftOnly) lines.push('You checked your food at home, so the old list has only the meals still to come.');
  if (old.householdSize !== next.householdSize) {
    lines.push(`The old list is for ${people(old.householdSize)}, the new one for ${people(next.householdSize)}.`);
  }
  if (old.unpricedCount > 0 || next.unpricedCount > 0) lines.push('Some items have no price yet, so the real totals will be higher.');
  return lines;
}

/** "1 person", "3 people". */
export const people = (n: number) => (n === 1 ? '1 person' : `${n} people`);

/** "For 7 days, 2 people". After a new plan the list also has what is left of the day before it starts. */
export function listForText(days: number, list: Pick<GroceryListResponse, 'householdSize' | 'restOfDay' | 'mealsLeftOnly'>): string {
  if (list.mealsLeftOnly) return `For the meals still to come, ${people(list.householdSize)}`;
  return `For ${days} days${list.restOfDay ? ` and the rest of ${dateLabel(list.restOfDay)}` : ''}, ${people(list.householdSize)}`;
}

// ---------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------

export interface GroceryProblem {
  title: string;
  message: string;
  offline: boolean;
  /**
   * What helps: try the same thing again, approve the plan, build a new plan, or load the plan again.
   */
  fix: 'retry' | 'approve' | 'rebuild' | 'reload';
}

/** A clear title, message and next step for a failed grocery list load. */
export function describeGroceryError(err: unknown): GroceryProblem {
  if (err instanceof NetworkError) return { title: "Can't reach Eat2Goal", message: err.message, offline: true, fix: 'retry' };
  const wait = waitProblem(err);
  if (wait) return { ...wait, offline: false, fix: 'retry' };
  const code = err instanceof ApiError ? err.code : '';
  if (code === 'PLAN_NOT_APPROVED') {
    return { title: 'Approve your plan first', message: 'Your grocery list is made from the plan you approve.', offline: false, fix: 'approve' };
  }
  if (code === 'PLAN_REPLACED') {
    return { title: 'You have a newer plan', message: 'Reload to see the grocery list of your current plan.', offline: false, fix: 'reload' };
  }
  if (code === 'GROCERY_LIST_UNAVAILABLE') {
    return {
      title: 'This plan is too old for a grocery list',
      message: 'It was approved before grocery lists existed. Build a new plan to get one.',
      offline: false,
      fix: 'rebuild',
    };
  }
  if (code === 'NOT_FOUND') {
    return { title: 'We could not find this plan', message: 'It may have been replaced. Reload to see your current plan.', offline: false, fix: 'reload' };
  }
  const message =
    err instanceof ApiError && err.status >= 400 && err.status < 500
      ? err.message
      : 'Something went wrong on our side. Please try again.';
  return { title: "We couldn't load your grocery list", message, offline: false, fix: 'retry' };
}

export interface SaveProblem {
  title: string;
  message: string;
  offline: boolean;
  /** False when trying again would fail the same way: only Close is offered. */
  canRetry: boolean;
}

/** What the "I have this" sheet shows when a save fails. The typed amount is kept. */
export function describeSaveError(err: unknown): SaveProblem {
  if (err instanceof NetworkError) return { title: "Can't reach Eat2Goal", message: `${err.message} Your amount is kept.`, offline: true, canRetry: true };
  if (err instanceof ApiError && err.code === 'UNKNOWN_FOOD') {
    return {
      title: "This food can't be saved at home",
      message: 'It was removed from our food list. You can still buy it or find it in a shop.',
      offline: false,
      canRetry: false,
    };
  }
  // 429 (too many requests) passes after a moment.
  const wait = waitProblem(err);
  if (wait) return { title: wait.title, message: `${wait.message} Your amount is kept.`, offline: false, canRetry: true };
  // A 400 would come back the same.
  if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
    return { title: "We couldn't save this", message: err.message, offline: false, canRetry: false };
  }
  return { title: "We couldn't save this", message: 'Something went wrong on our side. Your amount is kept.', offline: false, canRetry: true };
}
