import '@testing-library/jest-dom/vitest';
import { afterAll } from 'vitest';

// Recharts batches renders through a short timer (Redux Toolkit). If a chart was still
// rendering when a test file ends, that timer would fire after jsdom is torn down and fail
// on the missing `cancelAnimationFrame`. Let pending timers run while jsdom still exists.
afterAll(async () => {
  await new Promise((resolve) => setTimeout(resolve, 50));
});
