import { describe, expect, it } from 'vitest';
import { dayMisses } from './dayMisses.js';

const targets = { calories: 2000, protein: 100, fat: 56, carbs: 274 };
const day = (failedRules: string[], totals = {}, treat = false) => ({
  meals: [{ slot: 'lunch' as const, isTreat: false }, { slot: 'dinner' as const, isTreat: treat }],
  totals: { kcal: 2000, protein: 100, costInr: 100, ...totals },
  failedRules,
});

describe('dayMisses', () => {
  it('a day that passes has none', () => expect(dayMisses(day([]), targets)).toEqual([]));

  it('says how much protein is missing', () => {
    expect(dayMisses(day(['protein'], { protein: 88 }), targets)).toEqual([{ rule: 'protein', direction: 'low', amount: 12 }]);
  });

  it('takes the share of a treat meal out first', () => {
    const [miss] = dayMisses(day(['protein'], { protein: 60 }, true), targets);
    expect(miss!.amount).toBeLessThan(40);
  });

  it('counts calories and the floor as one reason', () => {
    expect(dayMisses(day(['calories', 'floor'], { kcal: 1700 }), targets)).toEqual([{ rule: 'calories', direction: 'low', amount: 300 }]);
  });

  it('an old plan without saved targets gives the reason without a number', () => {
    expect(dayMisses(day(['protein', 'fat']))).toEqual([{ rule: 'protein' }, { rule: 'fat' }]);
  });
});
