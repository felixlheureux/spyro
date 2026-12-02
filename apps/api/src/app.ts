import crypto from 'node:crypto';
import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { logger } from './platform/logging/index.js';
import { errorHandler } from './platform/errors/index.js';
import { healthRouter } from './platform/health/api.js';
import { firesRouter } from './modules/fires/api.js';
import { sensorsRouter } from './modules/sensors/api.js';
import { weatherRouter } from './modules/weather/api.js';
import { alertsRouter } from './modules/alerts/api.js';
import { callsRouter } from './modules/calls/api.js';

export function createApp(): Express {
  const app = express();

  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  // Request ID middleware
  app.use((req, res, next) => {
    const requestId = (req.headers['x-request-id'] as string) || crypto.randomUUID();
    req.headers['x-request-id'] = requestId;
    res.setHeader('x-request-id', requestId);
    next();
  });

  // Request logger
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.headers['x-request-id'] as string,
      customLogLevel: (_req, res, err) => {
        if (res.statusCode >= 500 || err) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
    }),
  );

  // Platform and module routes
  app.use('/api', healthRouter);
  app.use('/api', firesRouter);
  app.use('/api', sensorsRouter);
  app.use('/api', weatherRouter);
  app.use('/api', alertsRouter);
  app.use('/api', callsRouter);

  // Central error handler
  app.use(errorHandler);

  return app;
}
