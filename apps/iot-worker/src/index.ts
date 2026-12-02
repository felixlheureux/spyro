import { loadWeatherBaseline } from '@spyro/weather';
import pino from 'pino';
import { readFile } from 'node:fs/promises';
import {
  loadWorkerConfig,
  SensorBatteriesSchema,
  fetchFireExposure,
  fetchSensors,
  generateSensorReading,
  sendTelemetryBatch,
} from './worker.js';

const config = loadWorkerConfig();
const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
});

let isRunning = true;
let timer: NodeJS.Timeout | null = null;

async function startWorker() {
  const [baseline, batteriesJson] = await Promise.all([
    loadWeatherBaseline(),
    readFile(new URL('../data/sensor-batteries.json', import.meta.url), 'utf8'),
  ]);
  const { sensors: batteries } = SensorBatteriesSchema.parse(JSON.parse(batteriesJson));
  const batteryByCode = new Map(batteries.map(({ code, battery }) => [code, battery]));
  logger.info(
    { workerId: config.workerId, apiBaseUrl: config.apiBaseUrl },
    'Starting IoT worker runtime...',
  );

  let sensors = await fetchSensors(config.apiBaseUrl, logger);
  while (isRunning && sensors.length === 0) {
    await new Promise((r) => setTimeout(r, 2000));
    sensors = await fetchSensors(config.apiBaseUrl, logger);
  }

  if (!isRunning) return;
  logger.info({ sensorCount: sensors.length }, 'Loaded sensors for telemetry generation.');

  const tick = async () => {
    if (!isRunning) return;

    const now = new Date().toISOString();
    try {
      const [latestSensors, fireExposure] = await Promise.all([
        fetchSensors(config.apiBaseUrl, logger),
        fetchFireExposure(config.apiBaseUrl, logger),
      ]);
      sensors = latestSensors;
      const items = sensors.slice(0, config.telemetryBatchSize).map((sensor) => {
        const battery = batteryByCode.get(sensor.code);
        if (battery === undefined) throw new Error(`Missing battery for sensor ${sensor.code}`);
        return generateSensorReading(
          sensor,
          baseline,
          battery,
          now,
          config.seed,
          fireExposure.get(sensor.id),
        );
      });

      if (items.length > 0) {
        const success = await sendTelemetryBatch(config.apiBaseUrl, { items }, logger);
        if (success) {
          logger.info({ count: items.length }, `batch sent sensors=${items.length}`);
        }
      }
    } catch (err) {
      logger.error({ err }, 'Unable to generate telemetry for this tick');
    }

    if (isRunning) {
      timer = setTimeout(tick, config.telemetryIntervalMs);
    }
  };

  timer = setTimeout(tick, config.telemetryIntervalMs);
}

function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down IoT worker gracefully');
  isRunning = false;
  if (timer) clearTimeout(timer);
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

startWorker().catch((err) => {
  logger.error({ err }, 'Worker fatal error');
  process.exit(1);
});
