import { Router, type IRouter } from 'express';
import { z } from 'zod';
import { AlertSelectionSchema, type Alert } from '@spyro/contracts';
import { AppError } from '../../platform/errors/index.js';
import {
  acknowledgeAlert,
  acknowledgeAlerts,
  findUnresolvedAlerts,
  resolveAlert,
  resolveAlerts,
} from './database.js';
import type { AlertRecord } from './schema.js';

export const alertsRouter: IRouter = Router();

function toAlert(record: AlertRecord): Alert {
  return {
    id: record.id,
    sensorId: record.sensorId,
    type: record.type,
    severity: record.severity,
    status: record.status,
    measuredValue: record.measuredValue,
    referenceValue: record.referenceValue,
    firstDetectedAt: record.firstDetectedAt.toISOString(),
    lastDetectedAt: record.lastDetectedAt.toISOString(),
    acknowledgedAt: record.acknowledgedAt?.toISOString() ?? null,
    resolvedAt: record.resolvedAt?.toISOString() ?? null,
  };
}

// GET /api/alerts
alertsRouter.get('/alerts', async (_req, res, next) => {
  try {
    const records = await findUnresolvedAlerts();
    res.status(200).json(records.map(toAlert));
  } catch (err) {
    next(err);
  }
});

// POST /api/alerts/:id/acknowledge
alertsRouter.post('/alerts/:id/acknowledge', async (req, res, next) => {
  try {
    const id = z.uuid().parse(req.params.id);
    const alert = await acknowledgeAlert(id, new Date());

    if (!alert) {
      throw new AppError('ALERT_NOT_FOUND', 404, `Alert ${id} not found`);
    }

    res.status(200).json(toAlert(alert));
  } catch (err) {
    next(err);
  }
});

// POST /api/alerts/acknowledge
alertsRouter.post('/alerts/acknowledge', async (req, res, next) => {
  try {
    const { alertIds } = AlertSelectionSchema.parse(req.body);
    res.status(200).json({ updatedCount: await acknowledgeAlerts(alertIds, new Date()) });
  } catch (err) {
    next(err);
  }
});

// POST /api/alerts/resolve
alertsRouter.post('/alerts/resolve', async (req, res, next) => {
  try {
    const { alertIds } = AlertSelectionSchema.parse(req.body);
    res.status(200).json({ updatedCount: await resolveAlerts(alertIds, new Date()) });
  } catch (err) {
    next(err);
  }
});

// POST /api/alerts/:id/resolve
alertsRouter.post('/alerts/:id/resolve', async (req, res, next) => {
  try {
    const id = z.uuid().parse(req.params.id);
    const alert = await resolveAlert(id, new Date());

    if (!alert) {
      throw new AppError('ALERT_NOT_FOUND', 404, `Alert ${id} not found`);
    }

    res.status(200).json(toAlert(alert));
  } catch (err) {
    next(err);
  }
});
