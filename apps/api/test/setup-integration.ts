import { afterAll, beforeEach } from 'vitest';
import { resetDatabase, pool } from './support/test-db.js';

beforeEach(resetDatabase);
afterAll(async () => {
  await pool.end();
});
