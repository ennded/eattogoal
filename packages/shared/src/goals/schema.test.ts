import { describe, expect, it } from 'vitest';
import { goalSelectionSchema } from './schema.js';

describe('goalSelectionSchema', () => {
  it('accepts one main goal and no add-ons', () => {
    expect(() => goalSelectionSchema.parse({ mainGoal: 'lose', addOns: [] })).not.toThrow();
  });

  it('accepts one main goal and two add-ons (3 total)', () => {
    expect(() =>
      goalSelectionSchema.parse({ mainGoal: 'eat_healthy', addOns: ['quick_meals', 'budget'] }),
    ).not.toThrow();
  });

  it('rejects more than 2 add-ons', () => {
    expect(() =>
      goalSelectionSchema.parse({
        mainGoal: 'lose',
        addOns: ['more_protein', 'budget', 'quick_meals'],
      }),
    ).toThrow();
  });

  it('rejects an invalid main goal', () => {
    expect(() =>
      goalSelectionSchema.parse({ mainGoal: 'invalid_goal', addOns: [] }),
    ).toThrow();
  });

  it('rejects an invalid add-on', () => {
    expect(() =>
      goalSelectionSchema.parse({ mainGoal: 'lose', addOns: ['invalid_addon'] }),
    ).toThrow();
  });

  it('rejects missing mainGoal', () => {
    expect(() => goalSelectionSchema.parse({ addOns: [] })).toThrow();
  });

  it('allows all valid main goals', () => {
    for (const goal of ['lose', 'gain', 'build_muscle', 'eat_healthy']) {
      expect(() => goalSelectionSchema.parse({ mainGoal: goal, addOns: [] })).not.toThrow();
    }
  });

  it('allows all valid add-ons', () => {
    expect(() =>
      goalSelectionSchema.parse({
        mainGoal: 'eat_healthy',
        addOns: ['more_protein', 'home_style'],
      }),
    ).not.toThrow();
  });
});
