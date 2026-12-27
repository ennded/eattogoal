import type { ChangedPlanResponse, GroceryPreviewResponse, PlanDish, PlanResponse } from '@eat2goal/shared';

export const UNDO_ID = '75a1f0c2e4b0a1b2c3d4e5f6';

export function previewBody(planId: string, totalCostInr = 900): GroceryPreviewResponse {
  return { planId, firstDay: '2026-12-07', householdSize: 1, totalCostInr, hasEstimates: true, unpricedCount: 0 };
}

/** What the server answers to a change: the plan, its grocery total and the id for Undo. */
export function changedBody(plan: PlanResponse, totalCostInr = 900, undoId: string | undefined = UNDO_ID): ChangedPlanResponse {
  return { ...plan, ...(undoId ? { undoId } : {}), groceryPreview: previewBody(plan.id, totalCostInr) };
}

/** A made-up dish of the dish list. */
export function dishBody(recipeId: string, name: string, overrides: Partial<PlanDish> = {}): PlanDish {
  return {
    recipeId, name, homeMeasure: '1 katori', kcal: 210, protein: 12, carbs: 25, fat: 6, costInr: 20,
    after: { kcal: 2110, protein: 100, carbs: 275, fat: 66, costInr: 140 },
    misses: [], belowFloor: false, tooMuchSoya: false,
    ...overrides,
  };
}
