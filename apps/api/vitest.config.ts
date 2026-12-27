import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // Each file starts its own MongoDB. More at once overloads the machine, and tests then time out.
    // The sample import takes a few seconds, and much longer when the emulator and Expo also run.
    testTimeout: 20_000,
    maxWorkers: '40%',
  },
});
