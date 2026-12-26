import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // Each file starts its own MongoDB. More at once overloads the machine, and tests then time out.
    maxWorkers: '40%',
  },
});
