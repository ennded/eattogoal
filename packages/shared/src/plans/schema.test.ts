import { describe, expect, it } from 'vitest';
import {
  MAX_AVOID_FOODS,
  MAX_PINNED_MEALS,
  avoidFoodIdsSchema,
  feedbackRatingSchema,
  feedbackReasonSchema,
  pinnedMealSchema,
  planMealKindSchema,
  planStatusSchema,
} from './schema.js';

const ID = '507f1f77bcf86cd799439011';

describe('pinnedMealSchema', () => {
  it('accepts a recipe on a weekday and slot', () => {
    expect(pinnedMealSchema.safeParse({ recipeId: ID, weekday: 0, slot: 'breakfast' }).success).toBe(true);
    expect(pinnedMealSchema.safeParse({ recipeId: ID, weekday: 6, slot: 'dinner' }).success).toBe(true);
  });
  it.each([-1, 7, 1.5])('rejects weekday %s', (weekday) => {
    expect(pinnedMealSchema.safeParse({ recipeId: ID, weekday, slot: 'lunch' }).success).toBe(false);
  });
  it('rejects a bad slot or recipe id', () => {
    expect(pinnedMealSchema.safeParse({ recipeId: ID, weekday: 1, slot: 'brunch' }).success).toBe(false);
    expect(pinnedMealSchema.safeParse({ recipeId: 'nope', weekday: 1, slot: 'lunch' }).success).toBe(false);
  });
});

describe('plan enums and limits', () => {
  it('has the agreed values', () => {
    expect(feedbackRatingSchema.options).toEqual(['like', 'dislike', 'never']);
    expect(feedbackReasonSchema.options).toEqual(['taste', 'ingredient', 'too_long', 'too_expensive']);
    expect(planStatusSchema.options).toEqual(['draft', 'approved']);
    expect(planMealKindSchema.options).toEqual(['recipe', 'side', 'treat']);
    expect(MAX_PINNED_MEALS).toBe(28);
  });
  it('avoidFoodIds takes Food ids up to the limit', () => {
    expect(avoidFoodIdsSchema.safeParse([ID]).success).toBe(true);
    expect(avoidFoodIdsSchema.safeParse(['x']).success).toBe(false);
    const ids = Array.from({ length: MAX_AVOID_FOODS + 1 }, (_, i) => i.toString(16).padStart(24, '0'));
    expect(avoidFoodIdsSchema.safeParse(ids.slice(0, MAX_AVOID_FOODS)).success).toBe(true);
    expect(avoidFoodIdsSchema.safeParse(ids).success).toBe(false);
  });
  it('avoidFoodIds rejects the same food twice', () => {
    const other = '507f1f77bcf86cd799439012';
    expect(avoidFoodIdsSchema.safeParse([ID, other]).success).toBe(true);
    const repeated = avoidFoodIdsSchema.safeParse([ID, other, ID]);
    expect(repeated.success).toBe(false);
    expect(repeated.error?.issues[0]?.message).toBe('The avoid list has a food twice');
    expect(avoidFoodIdsSchema.safeParse([ID, ID.toUpperCase()]).success).toBe(false);
  });
});
