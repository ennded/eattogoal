import { describe, expect, it } from 'vitest';
import { CONSENT_TEXT, isOwnerNameMissing } from './legal.js';

describe('isOwnerNameMissing', () => {
  it.each(['[OWNER NAME]', '', '   ', '[Your name]'])('%j is not a real name', (name) => {
    expect(isOwnerNameMissing(name)).toBe(true);
  });

  it('accepts a name', () => {
    expect(isOwnerNameMissing('Mock Owner Pvt. Ltd.')).toBe(false);
  });
});

it('the consent has the agreed words', () => {
  expect(CONSENT_TEXT).toBe('I agree that Eat2Goal uses my body, diet, allergy and health check answers to make my plan.');
});
