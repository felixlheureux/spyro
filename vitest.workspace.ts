import { defineWorkspace } from 'vitest/config';

export default defineWorkspace([
  'apps/api/vitest.config.ts',
  'apps/web/vitest.config.ts',
  'apps/iot-worker/vitest.config.ts',
  'apps/fire-runner/vitest.config.ts',
]);
