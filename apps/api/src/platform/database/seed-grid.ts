import { parseArgs } from 'node:util';
import { generateFireGrid } from '../../modules/fires/database.js';
import { loadFireGridConfiguration } from '../../modules/fires/grid.js';
import { logger } from '../logging/index.js';
import { pool } from './index.js';

try {
  const { values } = parseArgs({ options: { 'cell-size': { type: 'string', default: '50' } } });
  const config = await loadFireGridConfiguration(Number(values['cell-size']));
  const result = await generateFireGrid(config);
  logger.info({ gridId: config.gridId, ...result }, 'Static fire grid generated locally');
} catch (error) {
  logger.error({ err: error }, 'Static fire grid generation failed');
  process.exitCode = 1;
} finally {
  await pool.end();
}
