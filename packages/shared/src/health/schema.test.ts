import { describe, expect, it } from 'vitest';
import { healthResponseSchema } from './schema.js';

describe('healthResponseSchema', () => {
  it('accepts a valid health response', () => {
    const valid = {
      status: 'ok',
      db: 'connected',
      version: '0.0.0',
      time: new Date().toISOString(),
    };

    expect(healthResponseSchema.parse(valid)).toEqual(valid);
  });

  it('rejects an invalid health response', () => {
    const invalid = {
      status: 'ok',
      db: 'maybe',
      version: '0.0.0',
      time: new Date().toISOString(),
    };

    expect(() => healthResponseSchema.parse(invalid)).toThrow();
  });
});
