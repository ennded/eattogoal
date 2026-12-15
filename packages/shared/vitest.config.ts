import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/nutrition/**/*.ts'],
      exclude: ['src/nutrition/**/*.test.ts'],
      thresholds: {
        // Global: applies to all included files. When coverage expands beyond
        // nutrition, non-nutrition shared files are held to 95%.
        lines: 95,
        statements: 95,
        branches: 95,
        functions: 95,
        // Per-glob: enforce 100% strictly for the nutrition engine.
        'src/nutrition/**': {
          lines: 100,
          statements: 100,
          branches: 100,
          functions: 100,
        },
      },
    },
  },
});
