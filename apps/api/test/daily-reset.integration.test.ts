import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FireCurrentResponse } from '@spyro/contracts';
import { db, sensors, telemetry, seedTestSensor } from './support/test-db.js';
import { createFireGridConfig } from './support/fire-grid.js';
import { generateFireGrid } from '../src/modules/fires/database.js';
import { cellCombustions, fireCells } from '../src/modules/fires/schema.js';
import { alerts } from '../src/modules/alerts/schema.js';
import { calls } from '../src/modules/calls/schema.js';
import { nextReset, resetEnvironment } from '../src/platform/database/daily-reset.js';

const instant = new Date('2026-11-11T12:00:00.000Z');
const simulationId = '123e4567-e89b-42d3-a456-426614174000';
let runner: Server | undefined;
let runnerRequests: string[] = [];

async function startRunner(current: FireCurrentResponse) {
  runner = createServer((req, res) => {
    runnerRequests.push(`${req.method} ${req.url}`);
    const body = req.url === '/fires/current' ? current : { simulationId };
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => runner!.listen(0, '127.0.0.1', resolve));
  vi.stubEnv('FIRE_RUNNER_BASE_URL', `http://127.0.0.1:${(runner.address() as AddressInfo).port}`);
}

async function seedEnvironment() {
  const sensor = await seedTestSensor({
    code: 'SENSOR-001',
    location: [-74.5, 46.2],
    disabledAt: instant,
  });
  await db.insert(telemetry).values({
    sensorId: sensor.id,
    observedAt: instant,
    temperature: 20,
    humidity: 50,
    windSpeed: 10,
    windDirection: 90,
    smoke: 0,
    battery: 95,
  });
  await db.insert(alerts).values({
    sensorId: sensor.id,
    type: 'smoke_high',
    severity: 'critical',
    measuredValue: 160,
    firstDetectedAt: instant,
    lastDetectedAt: instant,
  });
  await generateFireGrid(await createFireGridConfig('test-grid', 1, 1));
  await db.insert(cellCombustions).values({
    simulationId,
    cellId: 'test-grid:0:0',
    ignitedAt: instant,
    burnDurationMs: 10000,
  });
  await db.insert(calls).values({ number: '+15145550100', status: 'failed', calledAt: instant });
}

afterEach(async () => {
  if (runner) {
    await new Promise<void>((resolve) => {
      runner!.close(() => resolve());
      runner!.closeAllConnections();
    });
    runner = undefined;
  }
  runnerRequests = [];
  vi.unstubAllEnvs();
});

describe('daily environment reset', () => {
  it('clears produced data, re-enables sensors and keeps the fleet and grid', async () => {
    await startRunner({ status: 'idle' });
    await seedEnvironment();

    await resetEnvironment();

    expect(await db.select().from(telemetry)).toEqual([]);
    expect(await db.select().from(alerts)).toEqual([]);
    expect(await db.select().from(cellCombustions)).toEqual([]);
    expect(await db.select().from(calls)).toEqual([]);
    expect(await db.select().from(sensors)).toMatchObject([
      { code: 'SENSOR-001', disabledAt: null },
    ]);
    expect(await db.select().from(fireCells)).toHaveLength(1);
    expect(runnerRequests).toEqual(['GET /fires/current']);
  });

  it('stops the active fire before clearing its history', async () => {
    await startRunner({
      status: 'active',
      fire: {
        simulationId,
        ignitionCellId: 'test-grid:0:0',
        ignitedAt: instant.toISOString(),
        weather: {
          observedAt: instant.toISOString(),
          temperature: 20,
          humidity: 50,
          windSpeed: 10,
          windDirection: 90,
          sources: { temperature: 'historical', humidity: 'historical', wind: 'historical' },
        },
      },
    });
    await seedEnvironment();

    await resetEnvironment();

    expect(runnerRequests).toEqual(['GET /fires/current', `POST /fires/${simulationId}/stop`]);
    expect(await db.select().from(cellCombustions)).toEqual([]);
  });

  it('still resets the data when the fire runner is unreachable', async () => {
    vi.stubEnv('FIRE_RUNNER_BASE_URL', 'http://127.0.0.1:1');
    await seedEnvironment();

    await resetEnvironment();

    expect(await db.select().from(telemetry)).toEqual([]);
    expect(await db.select().from(cellCombustions)).toEqual([]);
  });
});

describe('next reset instant', () => {
  it('is the next local midnight, across the November time change', () => {
    vi.stubEnv('TZ', 'America/Toronto');
    // Toronto leaves daylight time on 2026-11-01: midnight moves from 04:00Z to 05:00Z.
    expect(nextReset(new Date('2026-10-31T16:00:00.000Z')).toISOString()).toBe(
      '2026-11-01T04:00:00.000Z',
    );
    expect(nextReset(new Date('2026-11-01T17:00:00.000Z')).toISOString()).toBe(
      '2026-11-02T05:00:00.000Z',
    );
  });
});
