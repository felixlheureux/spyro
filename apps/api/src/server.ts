import { createApp } from './app.js';
import { loadConfig } from './platform/config/index.js';
import { logger } from './platform/logging/index.js';

const config = loadConfig();
const app = createApp();

const server = app.listen(config.port, () => {
  logger.info({ port: config.port, env: config.nodeEnv }, 'API server started');
});

function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down server gracefully');
  server.close(() => {
    logger.info('HTTP server closed');
    process.exit(0);
  });

  setTimeout(() => {
    logger.error('Forced shutdown due to timeout');
    process.exit(1);
  }, 10000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
