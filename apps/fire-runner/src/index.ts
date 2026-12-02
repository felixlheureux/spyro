import pino from 'pino';
import { loadFireRunnerConfig } from './runner.js';
import { loadFireGrid } from './grid.js';
import { createFireRunnerRuntime } from './api.js';
import type { Server } from 'node:http';

const config = loadFireRunnerConfig();
const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
});

logger.info({ apiBaseUrl: config.apiBaseUrl }, 'Fire Runner initialized');

let interval: NodeJS.Timeout | undefined;
let server: Server | undefined;
let stopped = false;

async function startRunner() {
  const grid = await loadFireGrid(config.apiBaseUrl, logger);
  const runtime = createFireRunnerRuntime(config, grid, logger);
  server = runtime.server;
  await new Promise<void>((resolve, reject) => {
    runtime.server.once('error', reject);
    runtime.server.listen(config.port, config.host, () => {
      runtime.server.off('error', reject);
      resolve();
    });
  });
  server.on('error', (err) => {
    logger.error({ err }, 'Fire runner HTTP server failed');
    shutdown('server error', 1);
  });
  logger.info({ cellCount: grid.size, port: config.port }, 'Fire grid loaded; runner ready');

  async function tick() {
    try {
      const state = await runtime.tick();
      logger.debug(state, 'Fire runner tick');
    } catch (err) {
      logger.error({ err }, 'Unable to persist pending combustions; will retry');
    }
    if (!stopped) interval = setTimeout(tick, config.tickIntervalMs);
  }
  interval = setTimeout(tick, config.tickIntervalMs);
}

function shutdown(signal: string, exitCode = 0) {
  logger.info({ signal }, 'Fire Runner shutting down');
  stopped = true;
  clearTimeout(interval);
  server?.close();
  process.exit(exitCode);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

startRunner().catch((err) => {
  logger.error({ err }, 'Unable to initialize fire runner');
  process.exitCode = 1;
});
