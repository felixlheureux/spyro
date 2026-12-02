import { Router, type IRouter } from 'express';
import { subHours } from 'date-fns';
import { z } from 'zod';
import { TelemetryBatchRequestSchema, TelemetryHistoryQuerySchema } from '@spyro/contracts';
import { AppError } from '../../platform/errors/index.js';
import { recordTelemetryAnomalies } from '../alerts/service.js';
import {
  findAllSensors,
  findLatestTelemetry,
  findSensorById,
  findTelemetryAverages,
  insertTelemetry,
  setSensorDisabledAt,
} from './database.js';

export const sensorsRouter: IRouter = Router();

// GET /api/sensors
sensorsRouter.get('/sensors', async (_req, res, next) => {
  try {
    const records = await findAllSensors();

    const result = records.map((s) => ({
      id: s.id,
      code: s.code,
      location: {
        type: 'Point' as const,
        coordinates: s.location,
      },
      disabledAt: s.disabledAt?.toISOString() ?? null,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    }));

    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

// GET /api/sensors/:id
sensorsRouter.get('/sensors/:id', async (req, res, next) => {
  try {
    const id = z.uuid().parse(req.params.id);
    const sensor = await findSensorById(id);

    if (!sensor) {
      throw new AppError('SENSOR_NOT_FOUND', 404, `Sensor ${id} not found`);
    }

    res.status(200).json({
      id: sensor.id,
      code: sensor.code,
      location: {
        type: 'Point' as const,
        coordinates: sensor.location,
      },
      disabledAt: sensor.disabledAt?.toISOString() ?? null,
      createdAt: sensor.createdAt.toISOString(),
      updatedAt: sensor.updatedAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/sensors/:id/deactivate
sensorsRouter.post('/sensors/:id/deactivate', async (req, res, next) => {
  try {
    const id = z.uuid().parse(req.params.id);
    const sensor = await setSensorDisabledAt(id, new Date());

    if (!sensor) {
      throw new AppError('SENSOR_NOT_FOUND', 404, `Sensor ${id} not found`);
    }

    res.status(200).json({
      id: sensor.id,
      code: sensor.code,
      location: {
        type: 'Point' as const,
        coordinates: sensor.location,
      },
      disabledAt: sensor.disabledAt?.toISOString() ?? null,
      createdAt: sensor.createdAt.toISOString(),
      updatedAt: sensor.updatedAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/sensors/:id/activate
sensorsRouter.post('/sensors/:id/activate', async (req, res, next) => {
  try {
    const id = z.uuid().parse(req.params.id);
    const sensor = await setSensorDisabledAt(id, null);

    if (!sensor) {
      throw new AppError('SENSOR_NOT_FOUND', 404, `Sensor ${id} not found`);
    }

    res.status(200).json({
      id: sensor.id,
      code: sensor.code,
      location: {
        type: 'Point' as const,
        coordinates: sensor.location,
      },
      disabledAt: sensor.disabledAt?.toISOString() ?? null,
      createdAt: sensor.createdAt.toISOString(),
      updatedAt: sensor.updatedAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/sensors/:id/telemetry/latest
sensorsRouter.get('/sensors/:id/telemetry/latest', async (req, res, next) => {
  try {
    const id = z.uuid().parse(req.params.id);
    const sensor = await findSensorById(id);

    if (!sensor) {
      throw new AppError('SENSOR_NOT_FOUND', 404, `Sensor ${id} not found`);
    }

    const reading = await findLatestTelemetry(id);

    if (!reading) {
      throw new AppError('TELEMETRY_NOT_FOUND', 404, `No telemetry found for sensor ${id}`);
    }

    res.status(200).json({
      id: reading.id,
      sensorId: reading.sensorId,
      observedAt: reading.observedAt.toISOString(),
      temperature: reading.temperature,
      humidity: reading.humidity,
      windSpeed: reading.windSpeed,
      windDirection: reading.windDirection,
      smoke: reading.smoke,
      battery: reading.battery,
      createdAt: reading.createdAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/sensors/:id/telemetry/history
sensorsRouter.get('/sensors/:id/telemetry/history', async (req, res, next) => {
  try {
    const id = z.uuid().parse(req.params.id);
    const query = TelemetryHistoryQuerySchema.parse(req.query);

    const sensor = await findSensorById(id);

    if (!sensor) {
      throw new AppError('SENSOR_NOT_FOUND', 404, `Sensor ${id} not found`);
    }

    const to = new Date();
    const from = subHours(to, query.hours);

    const bucketSeconds = Math.ceil((query.hours * 3600) / query.maxPoints);
    const buckets = await findTelemetryAverages(id, from, to, bucketSeconds);

    const totalReadings = buckets.reduce((total, item) => total + item.readings, 0);
    // A window that does not start on a bucket boundary can touch one extra bucket.
    const items = buckets.slice(-query.maxPoints);

    res.status(200).json({
      from: from.toISOString(),
      to: to.toISOString(),
      items: items.map((item) => ({
        sensorId: id,
        observedAt: item.observedAt.toISOString(),
        temperature: item.temperature,
        humidity: item.humidity,
        windSpeed: item.windSpeed,
        windDirection: item.windDirection === null ? null : (item.windDirection + 360) % 360,
        smoke: item.smoke,
        battery: item.battery,
      })),
      totalReadings,
      downsampled: items.length < totalReadings,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/telemetry/batch
sensorsRouter.post('/telemetry/batch', async (req, res, next) => {
  try {
    const batch = TelemetryBatchRequestSchema.parse(req.body);
    await insertTelemetry(batch.items);
    await recordTelemetryAnomalies(batch.items);

    res.status(201).json({
      processedCount: batch.items.length,
      ingestedAt: new Date().toISOString(),
    });
  } catch (err) {
    next(err);
  }
});
