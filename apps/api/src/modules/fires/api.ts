import { Router, type IRouter } from 'express';
import { FireCombustionBatchRequestSchema, FireSimulationIdSchema } from '@spyro/contracts';
import {
  findFireGridCells,
  findFireGridOutline,
  findFireState,
  findSensorFireExposure,
  insertFireCombustions,
} from './database.js';
import { loadFireGridConfiguration } from './grid.js';
import { getCurrentFire, startFire, stopFire } from './service.js';

export const firesRouter: IRouter = Router();

firesRouter.post('/fires', async (req, res, next) => {
  try {
    const result = await startFire(req.body, req.headers['x-request-id'] as string);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

firesRouter.post('/fires/:simulationId/stop', async (req, res, next) => {
  try {
    const simulationId = FireSimulationIdSchema.parse(req.params.simulationId);
    const result = await stopFire(simulationId, req.headers['x-request-id'] as string);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

firesRouter.post('/fires/combustions', async (req, res, next) => {
  try {
    const batch = FireCombustionBatchRequestSchema.parse(req.body);
    const config = await loadFireGridConfiguration();
    res.status(201).json(await insertFireCombustions(config.gridId, batch));
  } catch (err) {
    next(err);
  }
});

// GET /api/fires/grid
firesRouter.get('/fires/grid', async (_req, res, next) => {
  try {
    const config = await loadFireGridConfiguration();
    const cells = await findFireGridCells(config.gridId);

    res.status(200).json({ cells });
  } catch (err) {
    next(err);
  }
});

// GET /api/fires/grid/outline
firesRouter.get('/fires/grid/outline', async (_req, res, next) => {
  try {
    const config = await loadFireGridConfiguration();
    res.status(200).json(await findFireGridOutline(config.gridId));
  } catch (err) {
    next(err);
  }
});

// GET /api/fires/current
firesRouter.get('/fires/current', async (req, res, next) => {
  try {
    const current = await getCurrentFire(req.headers['x-request-id'] as string);
    res.status(200).json(current);
  } catch (err) {
    next(err);
  }
});

// GET /api/fires/exposure
firesRouter.get('/fires/exposure', async (req, res, next) => {
  try {
    const current = await getCurrentFire(req.headers['x-request-id'] as string);
    const exposure =
      current.status === 'active'
        ? await findSensorFireExposure(current.fire.simulationId)
        : { sensors: [] };
    res.status(200).json(exposure);
  } catch (err) {
    next(err);
  }
});

// GET /api/fires/:simulationId/state
firesRouter.get('/fires/:simulationId/state', async (req, res, next) => {
  try {
    const simulationId = FireSimulationIdSchema.parse(req.params.simulationId);
    const state = await findFireState(simulationId);

    res.status(200).json(state);
  } catch (err) {
    next(err);
  }
});
