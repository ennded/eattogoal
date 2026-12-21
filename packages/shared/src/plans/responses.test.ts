import { describe, expect, it } from 'vitest';
import { mealSplit } from '../nutrition/mealSplit.js';
import { planResponseSchema, targetsResponseSchema } from './responses.js';

const ID = '507f1f77bcf86cd799439011';
const totals = { kcal: 500, protein: 20, carbs: 60, fat: 15, costInr: 40 };

function plan(overrides: Record<string, unknown> = {}) {
  return {
    id: ID,
    weekStart: '2026-12-21',
    status: 'draft',
    approvedAt: null,
    warnings: [],
    summary: { averages: { ...totals, treatKcal: 0 }, estimatedGroceryCostInr: 1200, newMealCount: 1, treatCount: 0 },
    days: [
      {
        date: '2026-12-21',
        weekday: 0,
        meals: [
          { slot: 'lunch', kind: 'recipe', recipeId: ID, foodId: null, name: 'Rajma', portion: 1, homeMeasure: '1 katori', ...totals, isNewRecipe: false, isTreat: false, isPinned: false },
        ],
        totals,
        treatKcal: 0,
        proteinMet: true,
        checkPassed: true,
        warnings: [],
      },
    ],
    ...overrides,
  };
}

describe('planResponseSchema', () => {
  it('accepts a draft and an approved plan', () => {
    expect(planResponseSchema.safeParse(plan()).success).toBe(true);
    expect(planResponseSchema.safeParse(plan({ status: 'approved', approvedAt: '2026-12-21T06:00:00.000Z' })).success).toBe(true);
  });
  it.each([
    ['an unknown status', { status: 'done' }],
    ['a bad id', { id: 'nope' }],
    ['a week start that is not a date', { weekStart: '21 Dec' }],
    ['no days', { days: [] }],
  ])('rejects %s', (_name, overrides) => {
    expect(planResponseSchema.safeParse(plan(overrides)).success).toBe(false);
  });
});

describe('targetsResponseSchema', () => {
  const targets = { calories: 2000, protein: 90, fat: 55, carbs: 285 };
  it('accepts targets with their meal split', () => {
    expect(targetsResponseSchema.safeParse({ targets, mealSplit: mealSplit(targets) }).success).toBe(true);
  });
  it('rejects targets without protein', () => {
    expect(targetsResponseSchema.safeParse({ targets: { ...targets, protein: undefined }, mealSplit: mealSplit(targets) }).success).toBe(false);
  });
});
