import {
  MAX_PANTRY_GRAMS,
  WEEK_DAYS,
  buildGroceryList,
  estimateLeftovers,
  isFreshFood,
  keepsUntilTomorrow,
  shownFoodName,
  type PantryEstimateResponse,
  type ShopItem,
} from '@eat2goal/shared';
import { FoodModel } from '../../models/Food.js';
import { MealPlanModel, type MealPlanDocument, type PlanGrocery } from '../../models/MealPlan.js';
import { PantryModel, type PantryDocument } from '../../models/Pantry.js';
import { replacedPlanIds } from '../planner/activePlans.js';
import { addDays, daysBetween, indiaToday, mealIsOver } from '../planner/planDates.js';
import { loadShop, uncountedPart, usedNeeds } from './groceryList.js';

// What should be left at home: saved at home + packs of the last approved grocery list - meals that are over.

type LastPlan = Pick<MealPlanDocument, 'weekStart' | 'approvedAt'> & { grocery: PlanGrocery };

/** The newest approved plan with a grocery list that has started. A plan that was replaced does not count any more. */
async function lastApprovedPlan(userId: string, now: Date): Promise<LastPlan | null> {
  const today = indiaToday(now);
  return MealPlanModel.findOne({
    userId,
    status: 'approved',
    grocery: { $exists: true },
    _id: { $nin: await replacedPlanIds(userId) },
    // A plan that starts tomorrow can already have the rest of today on its list.
    $or: [{ weekStart: { $lte: today } }, { 'grocery.restOfDay': { $lte: today } }],
  })
    .sort({ weekStart: -1, approvedAt: -1 })
    .select('weekStart approvedAt grocery')
    .lean<LastPlan>();
}

/** The part of the last plan that is not in the saved amounts yet, and what of it was eaten. null: nothing to count. */
function openPart(plan: LastPlan | null, countedAt: Date | undefined, now: Date) {
  if (!plan) return null;
  const { byMeal } = plan.grocery;
  if (!byMeal?.length) {
    // An older plan has only the total of the week, so it counts once, when the week is over.
    const over = addDays(plan.weekStart, WEEK_DAYS) <= indiaToday(now);
    if (!over || (countedAt && plan.approvedAt && countedAt > plan.approvedAt)) return null;
    return { grocery: plan.grocery, counted: false, used: plan.grocery.needs.map((n) => ({ foodId: n.foodId.toString(), grams: n.rawGrams })) };
  }
  const { grocery, counted } = uncountedPart(plan.grocery, plan.approvedAt, countedAt);
  // Eaten since the approval or the last check. A meal that was over before does not make it due.
  const since = counted ? countedAt! : plan.approvedAt!;
  if (!grocery.byMeal!.some((row) => mealIsOver(row.date, row.slot, now) && !mealIsOver(row.date, row.slot, since))) return null;
  return { grocery, counted, used: usedNeeds(grocery.byMeal!, now) };
}

const shelfLifeOf = (foodId: string, items: ShopItem[]): number | null => {
  const days = items.filter((i) => i.foodIds.includes(foodId)).map((i) => i.shelfLifeDays);
  return days.length > 0 ? Math.min(...days) : null;
};

/** The day the food that is left was bought. What was at home is eaten first. */
function boughtDay(left: { grams: number; boughtGrams: number }, saved: PantryDocument['items'][number] | undefined, listDay: Date): Date {
  return left.grams <= left.boughtGrams ? listDay : (saved?.boughtOn ?? listDay);
}

async function workOut(userId: string, now: Date) {
  const [pantry, plan] = await Promise.all([PantryModel.findOne({ userId }).lean(), lastApprovedPlan(userId, now)]);
  const open = openPart(plan, pantry?.countedAt, now);
  if (!plan || !open) return { pantry, plan, open: null };

  const { grocery, counted, used } = open;
  // The user may have shopped before a swap: the list from the approval counts too, but only while nothing was checked since.
  const lists = [grocery.needs, ...(!counted && grocery.atApproval ? [grocery.atApproval] : [])];
  const saved = pantry?.items ?? [];
  const shop = await loadShop(userId, [...lists.flat(), ...saved].map((row) => row.foodId));
  const left = estimateLeftovers(
    shop.pantry,
    lists.map((needs) => buildGroceryList(needs.map((n) => ({ foodId: n.foodId.toString(), name: n.name, grams: n.rawGrams })), shop.pantry, shop.items).items),
    used,
  );
  const listDay = indiaToday(counted ? pantry!.countedAt! : (plan.approvedAt ?? plan.weekStart));
  const foods = left.map((food) => ({
    ...food,
    boughtOn: boughtDay(food, saved.find((i) => i.foodId.toString() === food.foodId), listDay),
    shelfLifeDays: shelfLifeOf(food.foodId, shop.items),
    onList: grocery.needs.some((n) => n.foodId.toString() === food.foodId),
  }));
  return { pantry, plan, open: { foods } };
}

/** GET /pantry/estimate. Saves nothing. */
export async function estimateHome(userId: string, now: Date): Promise<PantryEstimateResponse> {
  const { pantry, plan, open } = await workOut(userId, now);
  const answer: PantryEstimateResponse = { asOf: now.toISOString(), due: open !== null, unchecked: false, items: [], fridge: [], notCounted: [] };
  if (!open || !plan) return answer;

  const today = indiaToday(now);
  const { countedAt } = pantry ?? {};
  answer.unchecked = !countedAt || indiaToday(countedAt) < today;
  // On the last day a new plan is a new week: fresh food is never offered for that.
  const isMidWeek = addDays(plan.weekStart, WEEK_DAYS - 1) > today;
  const docs = await FoodModel.find({ _id: { $in: open.foods.map((f) => f.foodId) } }, { name: 1, displayName: 1, certifiedGlutenFree: 1, category: 1 }).lean();
  const byId = new Map(docs.map((d) => [d._id.toString(), d]));
  for (const { foodId, grams: left, boughtGrams, boughtOn, shelfLifeDays, onList } of open.foods) {
    const food = byId.get(foodId);
    if (!food) continue; // the food was deleted
    const name = shownFoodName(food);
    const grams = Math.min(left, MAX_PANTRY_GRAMS);
    const keeps = keepsUntilTomorrow(daysBetween(boughtOn, today), shelfLifeDays);
    if (!isFreshFood(food.category, shelfLifeDays) && keeps) answer.items.push({ foodId, name, grams, bought: boughtGrams > 0 });
    else if (isMidWeek && keeps && onList) answer.fridge.push({ foodId, name, grams });
    else answer.notCounted.push(name);
  }
  answer.items.sort((a, b) => a.name.localeCompare(b.name));
  answer.fridge.sort((a, b) => a.name.localeCompare(b.name));
  answer.notCounted.sort((a, b) => a.localeCompare(b));
  return answer;
}

/** The confirmed amounts with the day each food was bought, so fresh food does not get younger with every check. */
export async function boughtOnFor(userId: string, items: { foodId: string; grams: number }[], asOf: Date): Promise<{ foodId: string; grams: number; boughtOn?: Date }[]> {
  const { pantry, plan, open } = await workOut(userId, asOf);
  // Not known, for example when the first answer was lost and the user added a food: at the latest it was on the last list.
  const lastList = (id: string) => (plan?.approvedAt && plan.grocery.needs.some((n) => n.foodId.toString() === id) ? indiaToday(plan.approvedAt) : undefined);
  return items.map((item) => {
    const id = item.foodId.toLowerCase();
    const boughtOn = open?.foods.find((f) => f.foodId === id)?.boughtOn ?? pantry?.items.find((i) => i.foodId.toString() === id)?.boughtOn ?? lastList(id);
    return boughtOn ? { ...item, boughtOn } : item;
  });
}
