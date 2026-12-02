import { fileURLToPath } from 'node:url';
import { generateFireGrid } from '../../modules/fires/database.js';
import { loadFireGridConfiguration } from '../../modules/fires/grid.js';
import { logger } from '../logging/index.js';
import { pool } from './index.js';
import { seedDatabase } from './seed.js';

export async function prepareDevelopmentData() {
  const { seeded } = await seedDatabase({ onlyIfEmpty: true });
  const config = await loadFireGridConfiguration();
  const grid = await generateFireGrid(config);
  const result = { sensorsSeeded: seeded, gridId: config.gridId, ...grid };
  logger.info(result, 'Development data ready');
  return result;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await prepareDevelopmentData();
  } catch (error) {
    logger.error({ err: error }, 'Development data preparation failed');
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
