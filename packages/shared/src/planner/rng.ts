import type { Rng } from './types.js';

/** A small seeded random generator (mulberry32). The same seed always gives the same numbers, so tests are repeatable. */
export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Picks one item. Each weight is how likely the item is (a weight of 2 is twice as likely as 1). Weights must be above 0. */
export function pickWeighted<T>(items: T[], weights: number[], rng: Rng): T {
  const total = weights.reduce((sum, w) => sum + w, 0);
  let point = rng() * total;
  for (let i = 0; i < items.length; i++) {
    point -= weights[i]!;
    if (point < 0) return items[i]!;
  }
  return items[items.length - 1]!;
}
