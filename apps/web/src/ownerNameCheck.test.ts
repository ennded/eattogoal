import { describe, expect, it } from 'vitest';
import { assertOwnerName, ownerNameCheck } from '../ownerNameCheck';

describe('the owner name check of the web build', () => {
  it('stops the build while the placeholder is there, and says which file to change', () => {
    expect(() => assertOwnerName('[OWNER NAME]', undefined)).toThrow(/legal\.ts/);
    expect(() => assertOwnerName('', undefined)).toThrow();
  });

  it('only the exact value "true" lets the placeholder pass', () => {
    for (const value of ['', 'false', '1', 'TRUE']) expect(() => assertOwnerName('[OWNER NAME]', value)).toThrow();
    expect(() => assertOwnerName('[OWNER NAME]', 'true')).not.toThrow();
  });

  it('a real name passes without the setting', () => {
    expect(() => assertOwnerName('Mock Owner', undefined)).not.toThrow();
  });

  it('runs in builds only, not in the development server', () => {
    expect(ownerNameCheck().apply).toBe('build');
  });
});
