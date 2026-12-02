import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  test: {
    name: 'api',
    globals: true,
    environment: 'node',
    projects: [
      {
        test: {
          name: 'unit',
          include: ['src/**/*.unit.test.ts', 'test/**/*.unit.test.ts'],
        },
      },
      {
        test: {
          name: 'integration',
          include: ['src/**/*.integration.test.ts', 'test/**/*.integration.test.ts'],
          globalSetup: './test/global-setup.ts',
          setupFiles: './test/setup-integration.ts',
          fileParallelism: false,
          hookTimeout: 60000,
          teardownTimeout: 60000,
        },
      },
    ],
  },
});
