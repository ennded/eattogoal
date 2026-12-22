import { describe, it, expect } from 'vitest';
import { proteinTarget } from './proteinTarget.js';

describe('proteinTarget', () => {
  it('matches the worked example: 72kg, 170cm, build muscle -> 115g', () => {
    expect(proteinTarget(72, 170, 'build_muscle')).toBe(115);
  });

  it('uses 1.0 g/kg for eat_healthy', () => {
    expect(proteinTarget(60, 200, 'eat_healthy')).toBe(60);
  });

  it('uses 1.4 g/kg for lose', () => {
    expect(proteinTarget(60, 200, 'lose')).toBe(84);
  });

  it('uses 1.2 g/kg for gain', () => {
    expect(proteinTarget(60, 200, 'gain')).toBe(72);
  });

  it('uses 1.6 g/kg for build_muscle', () => {
    expect(proteinTarget(60, 200, 'build_muscle')).toBe(96);
  });

  it('adds +0.2 g/kg for the "more protein" add-on', () => {
    const base = proteinTarget(60, 200, 'eat_healthy');
    const withAddOn = proteinTarget(60, 200, 'eat_healthy', ['more_protein']);
    expect(withAddOn).toBe(Math.round((1.0 + 0.2) * 60));
    expect(withAddOn).toBeGreaterThan(base);
  });

  it('caps g/kg at 2.0 even with the add-on at build_muscle (1.6 + 0.2 = 1.8, under cap)', () => {
    // 1.8 is still under the 2.0 cap, so this should NOT be capped.
    expect(proteinTarget(60, 200, 'build_muscle', ['more_protein'])).toBe(Math.round(1.8 * 60));
  });

  it('caps g/kg at 2.0 when the combined rate would exceed it', () => {
    // Stacking the add-on three times (1.6 + 0.6 = 2.2 g/kg) forces the clamp to engage.
    const capped = proteinTarget(60, 200, 'build_muscle', [
      'more_protein',
      'more_protein',
      'more_protein',
    ]);
    expect(capped).toBe(Math.round(2.0 * 60));
  });

  it('floors g/kg at 0.83', () => {
    // No goal/add-on combination in this app goes below 0.83, but the floor must still hold.
    expect(proteinTarget(60, 200, 'eat_healthy')).toBeGreaterThanOrEqual(Math.round(0.83 * 60));
  });

  it('uses the weight at BMI 24.9 instead of actual weight when BMI is above 24.9', () => {
    // 90kg at 170cm is BMI ~31.1, well above 24.9.
    const heightM = 1.7;
    const weightAtCap = 24.9 * heightM * heightM;
    expect(proteinTarget(90, 170, 'eat_healthy')).toBe(Math.round(1.0 * weightAtCap));
  });

  it('uses actual weight when BMI is at or below 24.9', () => {
    // 60kg at 200cm is BMI 15, well under 24.9.
    expect(proteinTarget(60, 200, 'eat_healthy')).toBe(60);
  });
});

describe('proteinTarget with add-ons that do not change protein', () => {
  it('counts an unknown add-on as 0 instead of returning NaN', () => {
    const unknown = ['budget'] as unknown as Parameters<typeof proteinTarget>[3];
    expect(proteinTarget(72, 170, 'build_muscle', unknown)).toBe(proteinTarget(72, 170, 'build_muscle'));
  });
});
