import type { PlanMealResponse, PlanResponse, TargetsResponse } from '@eat2goal/shared';

const ID = '507f1f77bcf86cd799439011';
export const PLAN_ID = '507f191e810c19729de860ea';

function meal(slot: PlanMealResponse['slot'], name: string, homeMeasure: string, kcal: number, protein: number): PlanMealResponse {
  return {
    slot, name, homeMeasure, kcal, protein,
    kind: 'recipe', recipeId: ID, foodId: null, portion: 1, carbs: 50, fat: 10, costInr: 30,
    isNewRecipe: false, isTreat: false, isPinned: false,
  };
}

/** A made-up plan from Mon 7 Dec to Sun 13 Dec 2026. Day 1 has a protein side, day 2 has a treat dinner. */
export function planBody(overrides: Partial<PlanResponse> = {}): PlanResponse {
  const totals = { kcal: 2000, protein: 88, carbs: 250, fat: 60, costInr: 120 };
  return {
    id: PLAN_ID,
    weekStart: '2026-12-07',
    status: 'draft',
    approvedAt: null,
    warnings: [],
    summary: { averages: { ...totals, treatKcal: 0 }, estimatedGroceryCostInr: 1500, newMealCount: 1, treatCount: 1 },
    days: Array.from({ length: 7 }, (_, i) => ({
      date: `2026-12-${String(7 + i).padStart(2, '0')}`,
      weekday: i,
      meals: [
        meal('breakfast', `Besan chilla ${i + 1}`, '3 pieces', 420, 22),
        meal('lunch', `Rajma ${i + 1}`, '1½ katori', 610, 24),
        meal('snack', `Roasted chana ${i + 1}`, '1 handful', 200, 10),
        ...(i === 0 ? [{ ...meal('snack', 'Curd', '1 katori curd', 90, 5), kind: 'side' as const, recipeId: null, foodId: ID }] : []),
        i === 1
          ? { ...meal('dinner', 'Treat meal', 'Your choice', 550, 0), kind: 'treat' as const, recipeId: null, isTreat: true }
          : meal('dinner', `Paneer bhurji ${i + 1}`, '3 rotis', 680, 27),
      ],
      totals: { ...totals, kcal: 1900 + i },
      treatKcal: i === 1 ? 550 : 0,
      proteinMet: true,
      checkPassed: true,
      warnings: [],
    })),
    ...overrides,
  };
}

export const targetsBody: TargetsResponse = {
  targets: { calories: 2050, protein: 90, fat: 57, carbs: 294 },
  mealSplit: {
    breakfast: { calories: 500, protein: 22 },
    lunch: { calories: 700, protein: 30 },
    snack: { calories: 250, protein: 13 },
    dinner: { calories: 600, protein: 25 },
  },
};
