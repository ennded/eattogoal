import { describe, expect, it } from 'vitest';
import { createRng, pickWeighted } from './rng.js';

describe('createRng', () => {
  it('gives the same numbers for the same seed', () => {
    const a = createRng(42);
    const b = createRng(42);
    expect([a(), a(), a(), a()]).toEqual([b(), b(), b(), b()]);
  });
  it('gives different numbers for different seeds', () => {
    expect(createRng(1)()).not.toBe(createRng(2)());
  });
  it('stays from 0 up to (not including) 1', () => {
    const rng = createRng(7);
    for (let i = 0; i < 1000; i++) {
      const n = rng();
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(1);
    }
  });
});

describe('pickWeighted', () => {
  it('picks the first item when the number is 0', () => {
    expect(pickWeighted(['a', 'b', 'c'], [1, 1, 1], () => 0)).toBe('a');
  });
  it('picks the last item when the number is near 1', () => {
    expect(pickWeighted(['a', 'b', 'c'], [1, 1, 1], () => 0.999)).toBe('c');
  });
  it('falls back to the last item if rounding leaves nothing', () => {
    expect(pickWeighted(['a', 'b'], [1, 1], () => 1)).toBe('b');
  });
  it('picks a heavier item more often', () => {
    const rng = createRng(3);
    const counts = { light: 0, heavy: 0 };
    for (let i = 0; i < 2000; i++) counts[pickWeighted(['light', 'heavy'] as const, [1, 4], rng)] += 1;
    expect(counts.heavy).toBeGreaterThan(counts.light * 2.5);
    expect(counts.light).toBeGreaterThan(0);
  });
});
