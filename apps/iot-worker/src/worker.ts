import { z } from 'zod';
import { parseISO } from 'date-fns';
import { interpolateWeather, type WeatherBaseline } from '@spyro/weather';
export { interpolateWeather, WeatherBaselineSchema, type WeatherBaseline } from '@spyro/weather';
import type { Logger } from 'pino';
import {
  FireExposureResponseSchema,
  type Sensor,
  type TelemetryBatchRequest,
  type TelemetryReadingItem,
} from '@spyro/contracts';
import { hashString, randomFromSeed } from './deterministic.js';
import { exposeToFire, type FireExposure } from './fire-effect.js';

// Measurement range of typical low-cost sensors (SHT31 up to 125 °C, PMS5003 PM2.5 up to 1000 µg/m³).
const SENSOR_MAX_TEMPERATURE = 125;
const SENSOR_MAX_SMOKE = 1000;

export const SensorBatteriesSchema = z
  .object({
    sensors: z.array(z.object({ code: z.string().min(1), battery: z.number().min(60).max(100) })),
  })
  .superRefine(({ sensors }, context) => {
    if (new Set(sensors.map((sensor) => sensor.code)).size !== sensors.length) {
      context.addIssue({ code: 'custom', message: 'Battery sensor codes must be unique' });
    }
  });

export const WorkerConfigSchema = z.object({
  workerId: z.string().default('iot-worker-1'),
  apiBaseUrl: z.url().default('http://localhost:8080'),
  telemetryIntervalMs: z.coerce.number().positive().default(1000),
  telemetryBatchSize: z.coerce.number().positive().default(200),
  seed: z.coerce.number().default(42),
});

export type WorkerConfig = z.infer<typeof WorkerConfigSchema>;

export function loadWorkerConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  if (env === process.env) {
    try {
      process.loadEnvFile?.();
    } catch {
      try {
        process.loadEnvFile?.('../../.env');
      } catch {
        // Fallback to existing process.env
      }
    }
  }

  return WorkerConfigSchema.parse({
    workerId: env.IOT_WORKER_ID,
    apiBaseUrl: env.API_BASE_URL,
    telemetryIntervalMs: env.TELEMETRY_INTERVAL_MS,
    telemetryBatchSize: env.TELEMETRY_BATCH_SIZE,
    seed: env.SIMULATION_SEED,
  });
}

export function generateSensorReading(
  sensor: Pick<Sensor, 'id' | 'code'>,
  baseline: WeatherBaseline,
  battery: number,
  observedAt: string,
  seed: number,
  fireExposure?: FireExposure,
): TelemetryReadingItem {
  const instant = parseISO(observedAt);
  const weather = interpolateWeather(baseline, instant);
  const environment = fireExposure === undefined ? weather : exposeToFire(weather, fireExposure);
  const sensorSeed = hashString(`${seed}:${sensor.code}`);
  const bias = randomFromSeed(sensorSeed);
  const noise = randomFromSeed(hashString(`${sensorSeed}:${Math.floor(instant.getTime() / 1000)}`));
  const vary = (value: number, biasAmplitude: number, noiseAmplitude: number) =>
    value + (bias() * 2 - 1) * biasAmplitude + (noise() * 2 - 1) * noiseAmplitude;
  const round = (value: number) => Number(value.toFixed(3));

  return {
    sensorId: sensor.id,
    observedAt,
    temperature: round(Math.min(SENSOR_MAX_TEMPERATURE, vary(environment.temperature, 0.5, 0.1))),
    humidity: round(Math.min(100, Math.max(0, vary(environment.humidity, 2, 0.5)))),
    windSpeed: round(Math.max(0, vary(environment.windSpeed, 0.3, 0.1))),
    windDirection: ((round(vary(environment.windDirection, 3, 1)) % 360) + 360) % 360,
    smoke: round(Math.min(SENSOR_MAX_SMOKE, environment.smoke)),
    battery,
  };
}

export async function fetchSensors(apiBaseUrl: string, logger?: Logger): Promise<Sensor[]> {
  const url = `${apiBaseUrl}/api/sensors`;
  try {
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch sensors: ${res.status}`);
    }
    return (await res.json()) as Sensor[];
  } catch (err) {
    logger?.warn({ err, url }, 'Unable to fetch sensors from API');
    return [];
  }
}

/** Fire exposure by sensor ID; empty when nothing burns. */
export async function fetchFireExposure(
  apiBaseUrl: string,
  logger?: Logger,
): Promise<Map<string, FireExposure>> {
  const url = `${apiBaseUrl}/api/fires/exposure`;
  try {
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch fire exposure: ${res.status}`);
    }
    const { sensors } = FireExposureResponseSchema.parse(await res.json());
    return new Map(sensors.map(({ sensorId, ...exposure }) => [sensorId, exposure]));
  } catch (err) {
    // Telemetry stays lossy: this tick reports weather only rather than stalling.
    logger?.warn({ err, url }, 'Unable to fetch fire exposure from API');
    return new Map();
  }
}

export async function sendTelemetryBatch(
  apiBaseUrl: string,
  batch: TelemetryBatchRequest,
  logger?: Logger,
): Promise<boolean> {
  const url = `${apiBaseUrl}/api/telemetry/batch`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(batch),
    });
    return res.ok;
  } catch (err) {
    logger?.error({ err, url }, 'Failed to transmit telemetry batch to API');
    return false;
  }
}
