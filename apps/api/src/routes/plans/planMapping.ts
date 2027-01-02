import { Types, type HydratedDocument } from 'mongoose';
import { dayMisses, type PlanBuiltWith, type PlanDayResponse, type PlanResponse, type WeekDay } from '@eat2goal/shared';
import type { MealPlanDocument, PlanDayDocument, PlanDayTotals, PlanMealDocument } from '../../models/MealPlan.js';
import { openBuiltWith, openWantedNotes } from '../../services/planner/builtWith.js';
import { noteKey, type AllergyNote } from '../../services/planner/allergyNotes.js';
import { dayText, parseDay } from '../../services/planner/planDates.js';

/** Planner day -> database day. A recipe keeps its id in recipeId, a protein side in foodId. */
export function toDayDocument(day: WeekDay): PlanDayDocument {
  return {
    ...day,
    date: parseDay(day.date),
    meals: day.meals.map(({ recipeId, ...meal }) => ({
      ...meal,
      ...(meal.kind === 'recipe' ? { recipeId: new Types.ObjectId(recipeId!) } : {}),
      ...(meal.kind === 'side' ? { foodId: new Types.ObjectId(recipeId!) } : {}),
    })),
  };
}

const plainTotals = ({ kcal, protein, carbs, fat, costInr }: PlanDayTotals): PlanDayTotals => ({ kcal, protein, carbs, fat, costInr });

/** The fields of a meal that are the same in the planner, the database and the response. */
const plainMeal = (meal: PlanMealDocument) => ({
  slot: meal.slot,
  kind: meal.kind,
  name: meal.name,
  portion: meal.portion,
  homeMeasure: meal.homeMeasure,
  kcal: meal.kcal,
  protein: meal.protein,
  carbs: meal.carbs,
  fat: meal.fat,
  costInr: meal.costInr,
  isNewRecipe: meal.isNewRecipe,
  isTreat: meal.isTreat,
  isPinned: meal.isPinned,
  ...(meal.isAdded ? { isAdded: true } : {}),
  ...(meal.isOwn ? { isOwn: true } : {}),
  ...(meal.sides?.length ? { sides: [...meal.sides] } : {}),
});

/** Database days -> planner days. */
export function toWeekDays(plan: Pick<MealPlanDocument, 'days'>): WeekDay[] {
  return plan.days.map((day) => ({
    date: dayText(day.date),
    weekday: day.weekday,
    meals: day.meals.map((meal) => ({ ...plainMeal(meal), recipeId: (meal.recipeId ?? meal.foodId)?.toString() ?? null })),
    totals: plainTotals(day.totals),
    treatKcal: day.treatKcal,
    proteinMet: day.proteinMet,
    checkPassed: day.checkPassed,
    failedRules: [...day.failedRules],
    warnings: [...day.warnings],
    reasons: [...day.reasons],
  }));
}

export function toDayDto(day: PlanDayDocument, builtWith: PlanBuiltWith | undefined, notes: ReadonlyMap<string, AllergyNote>): PlanDayResponse {
  return {
    date: dayText(day.date),
    weekday: day.weekday,
    meals: day.meals.map((meal) => ({
      ...plainMeal(meal),
      recipeId: meal.recipeId?.toString() ?? null,
      foodId: meal.foodId?.toString() ?? null,
      ...notes.get(noteKey(meal)),
    })),
    totals: plainTotals(day.totals),
    treatKcal: day.treatKcal,
    proteinMet: day.proteinMet,
    checkPassed: day.checkPassed,
    misses: dayMisses(day, builtWith),
    warnings: [...day.warnings],
  };
}

/** What the user sees. The seed, the scoring notes (reasons) and the swap list stay on the server. */
export function toPlanDto(plan: HydratedDocument<MealPlanDocument>, notes: ReadonlyMap<string, AllergyNote>): PlanResponse {
  const { averages, estimatedGroceryCostInr, newMealCount, treatCount } = plan.summary;
  // Not the ones the user has added back since.
  const ownNames = new Set(plan.days.flatMap((day) => day.meals.filter((m) => m.isOwn).map((m) => m.name)));
  const leftOut = plan.status === 'draft' ? (plan.ownDishesLeftOut ?? []).filter((name) => !ownNames.has(name)) : [];
  const builtWith = openBuiltWith(plan);
  const wantedNotes = plan.status === 'draft' ? openWantedNotes(plan) : [];
  return {
    id: plan._id.toString(),
    weekStart: dayText(plan.weekStart),
    status: plan.status,
    approvedAt: plan.approvedAt?.toISOString() ?? null,
    warnings: [...plan.warnings],
    summary: {
      averages: { ...plainTotals(averages), treatKcal: averages.treatKcal },
      estimatedGroceryCostInr,
      newMealCount,
      treatCount,
    },
    days: plan.days.map((day) => toDayDto(day, builtWith, notes)),
    ...(builtWith ? { builtWith } : {}),
    ...(plan.groceryAtBuild ? { groceryAtBuild: { totalInr: plan.groceryAtBuild.totalInr, budgetInr: plan.groceryAtBuild.budgetInr } } : {}),
    ...(plan.status === 'approved' && plan.grocery?.byMeal?.length ? { canChange: true } : {}),
    ...(leftOut.length > 0 ? { ownDishesLeftOut: leftOut } : {}),
    ...(wantedNotes.length > 0 ? { wantedNotes } : {}),
  };
}
