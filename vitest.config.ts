import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  test: {
    projects: [
      'apps/api/vitest.config.ts',
      'apps/web/vitest.config.ts',
      'apps/iot-worker/vitest.config.ts',
      'apps/fire-runner/vitest.config.ts',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html', 'lcov'],
      include: [
        'apps/api/src/**/*.ts',
        'apps/web/src/**/*.{ts,tsx}',
        'apps/iot-worker/src/**/*.ts',
        'apps/fire-runner/src/**/*.ts',
        'packages/contracts/src/**/*.ts',
        'packages/weather/src/**/*.ts',
      ],
      exclude: [
        '**/tests/**',
        '**/*.test.*',
        '**/*.spec.*',
        '**/*.d.ts',
        '**/dist/**',
        '**/generated/**',
        '**/drizzle/**',
        'apps/api/src/server.ts',
        'apps/api/src/platform/database/migrate.ts',
        'apps/api/src/platform/database/seed.ts',
        'apps/web/src/main.tsx',
        'apps/web/src/components/ui/**',
      ],
      thresholds: {
        lines: 70,
        statements: 70,
        functions: 70,
        branches: 70,
      },
    },
  },
});
