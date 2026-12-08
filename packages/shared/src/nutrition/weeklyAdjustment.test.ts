import { describe, it, expect } from 'vitest';
import { weeklyAdjustment } from './weeklyAdjustment.js';
import type { WeighIn } from './schema.js';

function weeks(weights: number[]): WeighIn[] {
  return weights.map((weightKg, i) => ({
    date: `2026-01-${String(1 + i * 7).padStart(2, '0')}`,
    weightKg,
  }));
}

describe('weeklyAdjustment', () => {
  it('lowers the target by 100 kcal when "lose" is off pace for 2 weeks running', () => {
    const result = weeklyAdjustment(weeks([80, 80, 80]), 'lose', 'male', 2000);
    expect(result.changed).toBe(true);
    expect(result.newTarget).toBe(1900);
    expect(result.floorApplied).toBe(false);
  });

  it('raises the target by 100 kcal when "gain" is off pace for 2 weeks running', () => {
    const result = weeklyAdjustment(weeks([60, 60, 60]), 'gain', 'male', 2500);
    expect(result.changed).toBe(true);
    expect(result.newTarget).toBe(2600);
  });

  it('raises the target by 100 kcal when "build_muscle" is off pace for 2 weeks running', () => {
    const result = weeklyAdjustment(weeks([60, 60, 60]), 'build_muscle', 'male', 2500);
    expect(result.changed).toBe(true);
    expect(result.newTarget).toBe(2600);
  });

  it('does not change the target when progress matches the expected pace', () => {
    const result = weeklyAdjustment(weeks([80, 79.5, 79]), 'lose', 'male', 2000);
    expect(result.changed).toBe(false);
    expect(result.newTarget).toBe(2000);
  });

  it('does not change the target when only one of the last two weeks is off pace', () => {
    const result = weeklyAdjustment(weeks([80, 79.5, 79.5]), 'lose', 'male', 2000);
    expect(result.changed).toBe(false);
  });

  it('never changes the target for eat_healthy', () => {
    const result = weeklyAdjustment(weeks([70, 70, 70]), 'eat_healthy', 'male', 2200);
    expect(result.changed).toBe(false);
    expect(result.newTarget).toBe(2200);
  });

  it('does not flag a large change with fewer than 2 weigh-ins', () => {
    const result = weeklyAdjustment(weeks([80]), 'lose', 'male', 2000);
    expect(result.changed).toBe(false);
    expect(result.flagLargeChange).toBe(false);
  });

  it('does not change the target with fewer than 3 weigh-ins', () => {
    const result = weeklyAdjustment(weeks([80, 80]), 'lose', 'male', 2000);
    expect(result.changed).toBe(false);
    expect(result.newTarget).toBe(2000);
  });

  it('clamps the adjusted target at the sex floor', () => {
    const result = weeklyAdjustment(weeks([60, 60, 60]), 'lose', 'female', 1250);
    expect(result.changed).toBe(true);
    expect(result.newTarget).toBe(1200);
    expect(result.floorApplied).toBe(true);
  });

  it('flags a single-week change of more than 2kg for confirmation', () => {
    const result = weeklyAdjustment(weeks([80, 77]), 'lose', 'male', 2000);
    expect(result.flagLargeChange).toBe(true);
  });

  it('does not flag a single-week change of 2kg or less', () => {
    const result = weeklyAdjustment(weeks([80, 79]), 'lose', 'male', 2000);
    expect(result.flagLargeChange).toBe(false);
  });

  it('sorts weigh-ins by date before computing deltas', () => {
    const outOfOrder: WeighIn[] = [
      { date: '2026-01-15', weightKg: 80 },
      { date: '2026-01-01', weightKg: 80 },
      { date: '2026-01-08', weightKg: 80 },
    ];
    const result = weeklyAdjustment(outOfOrder, 'lose', 'male', 2000);
    expect(result.changed).toBe(true);
    expect(result.newTarget).toBe(1900);
  });
});
