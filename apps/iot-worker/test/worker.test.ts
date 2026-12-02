import { describe, expect, it, vi, beforeEach } from 'vitest';
import { readFile } from 'node:fs/promises';
import { TelemetryReadingItemSchema } from '@spyro/contracts';
import {
  loadWorkerConfig,
  WeatherBaselineSchema,
  SensorBatteriesSchema,
  generateSensorReading,
  fetchSensors,
  sendTelemetryBatch,
} from '../src/worker.js';
import { hashString, randomFromSeed } from '../src/deterministic.js';

const baseline = WeatherBaselineSchema.parse(
  JSON.parse(
    await readFile(
      new URL('../../../packages/weather/data/mont-tremblant-2026-09-01.json', import.meta.url),
      'utf8',
    ),
  ),
);
const batteries = SensorBatteriesSchema.parse(
  JSON.parse(await readFile(new URL('../data/sensor-batteries.json', import.meta.url), 'utf8')),
);

describe('IoT Worker Core Logic', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('loads valid worker configuration with defaults', () => {
    const config = loadWorkerConfig({});
    expect(config.workerId).toBe('iot-worker-1');
    expect(config.apiBaseUrl).toBe('http://localhost:8080');
    expect(config.telemetryIntervalMs).toBe(1000);
    expect(config.telemetryBatchSize).toBe(200);
    expect(config.seed).toBe(42);
  });

  it('pseudoRandom produces deterministic floating-point sequences', () => {
    const rand1 = randomFromSeed(hashString('42:SN-TREMBLANT-001'));
    const rand2 = randomFromSeed(hashString('42:SN-TREMBLANT-001'));

    const values1 = [rand1(), rand1(), rand1()];
    const values2 = [rand2(), rand2(), rand2()];

    expect(values1).toEqual(values2);
    values1.forEach((v) => {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    });
  });

  it('generateSensorReading creates valid telemetry bounded measurements', () => {
    const timestamp = '2026-09-10T12:00:00.000Z';
    const sensor = { id: '550e8400-e29b-41d4-a716-446655440000', code: batteries.sensors[0].code };
    const reading = generateSensorReading(
      sensor,
      baseline,
      batteries.sensors[0].battery,
      timestamp,
      42,
    );

    expect(TelemetryReadingItemSchema.safeParse(reading).success).toBe(true);
    expect(reading.sensorId).toBe(sensor.id);
    expect(reading.observedAt).toBe(timestamp);
    expect(reading.battery).toBe(batteries.sensors[0].battery);
    expect(reading.smoke).toBe(0);
    expect(reading.windDirection).toBeGreaterThanOrEqual(0);
    expect(reading.windDirection).toBeLessThanOrEqual(360);
  });

  it('fetchSensors returns sensors on success and empty array on failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => [{ id: 's-1', code: 'SN-01' }],
      }),
    );

    const sensors = await fetchSensors('http://localhost:8080');
    expect(sensors).toHaveLength(1);
    expect(sensors[0].id).toBe('s-1');

    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('Network error')));
    const failedSensors = await fetchSensors('http://localhost:8080');
    expect(failedSensors).toEqual([]);
  });

  it('sendTelemetryBatch transmits payload and returns boolean status', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({ ok: true }));
    const success = await sendTelemetryBatch('http://localhost:8080', {
      items: [
        {
          sensorId: 's-1',
          observedAt: new Date().toISOString(),
          temperature: 20,
          humidity: 40,
          windSpeed: 10,
          windDirection: 180,
          smoke: 0.01,
          battery: 95,
        },
      ],
    });
    expect(success).toBe(true);

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({ ok: false, status: 500 }));
    const failure = await sendTelemetryBatch('http://localhost:8080', { items: [] });
    expect(failure).toBe(false);
  });
});
