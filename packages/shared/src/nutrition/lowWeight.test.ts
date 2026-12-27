import { describe, expect, it } from 'vitest';
import { isTooLightToLose } from './lowWeight.js';

describe('isTooLightToLose', () => {
  // 18.5 x 2 m x 2 m = 74 kg
  it('is true only below BMI 18.5', () => {
    expect(isTooLightToLose('lose', 73.9, 200)).toBe(true);
    expect(isTooLightToLose('lose', 74, 200)).toBe(false);
    expect(isTooLightToLose('lose', 80, 200)).toBe(false);
  });

  it('is only about the "lose weight" goal', () => {
    for (const goal of ['gain', 'build_muscle', 'eat_healthy'] as const) expect(isTooLightToLose(goal, 40, 170)).toBe(false);
  });

  it('says nothing while weight or height is missing', () => {
    expect(isTooLightToLose('lose', undefined, 170)).toBe(false);
    expect(isTooLightToLose('lose', 40, null)).toBe(false);
  });
});
