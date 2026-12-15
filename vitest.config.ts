import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: [
            'packages/*/test/**/*.test.ts',
            'apps/web/test/**/*.test.ts',
            'scripts/test/**/*.test.mjs',
          ],
          benchmark: { include: ['packages/*/bench/**/*.bench.ts'] },
          environment: 'node',
        },
      },
      './apps/api/vitest.config.ts',
    ],
    coverage: {
      include: ['packages/crypto/src/**'],
      reporter: ['text'],
      thresholds: { statements: 95, branches: 95, functions: 95, lines: 95 },
    },
  },
});
