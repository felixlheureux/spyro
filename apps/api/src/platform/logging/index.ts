import pino from 'pino';

export function createLogger(logLevel: string = 'info') {
  return pino({
    level: logLevel,
  });
}

export const logger = createLogger(process.env.LOG_LEVEL || 'info');
