import { afterEach, describe, expect, it, vi } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { differenceInMilliseconds } from 'date-fns';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import {
  FireCurrentResponseSchema,
  FireExposureResponseSchema,
  FireStartResponseSchema,
  FireStopResponseSchema,
  FireStateResponseSchema,
  type GeoPoint,
} from '@spyro/contracts';
import { db, seedTestSensor } from '../../../../test/support/test-db.js';
import { createTestApp } from '../../../../test/support/test-app.js';
import { metricRectangle } from '../../../../test/support/fire-grid.js';
import { generateFireGrid } from '../database.js';
import { cellCombustions, fireCells } from '../schema.js';

const gridId = 'mt-utm18-50m-osm-v1';
let apiServer: Server | undefined;
let child: ChildProcess | undefined;

async function stopRunner() {
  if (child && child.exitCode === null && child.signalCode === null) {
    const exited = new Promise<void>((resolve) => child!.once('exit', () => resolve()));
    child.kill('SIGTERM');
    await exited;
  }
  child = undefined;
}

afterEach(async () => {
  await stopRunner();
  if (apiServer) {
    await new Promise<void>((resolve) => {
      apiServer!.close(() => resolve());
      apiServer!.closeAllConnections();
    });
    apiServer = undefined;
  }
  vi.unstubAllEnvs();
});

async function startStack({ waterSecond = true } = {}) {
  const location = await db.execute<{ x: number; y: number }>(sql`
    SELECT ST_X(point) AS x, ST_Y(point) AS y FROM (
      SELECT ST_Transform(ST_SetSRID(ST_MakePoint(-74.5, 46.2), 4326), 32618) AS point
    ) AS origin
  `);
  const { x, y } = location.rows[0];
  await generateFireGrid({
    gridId,
    cellSizeMetres: 50,
    waterAreas: [],
    boundary: await metricRectangle(x, y, x + 100, y + 50),
  });
  if (waterSecond) await db.update(fireCells).set({ isWater: true }).where(eq(fireCells.column, 1));
  const points = await db.execute<{ point: GeoPoint }>(sql`
    SELECT ST_AsGeoJSON(ST_Transform(ST_Centroid(geometry), 4326), 15)::jsonb AS point
    FROM ${fireCells} ORDER BY "column"
  `);
  const app = createTestApp();
  apiServer = await new Promise<Server>((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
  const apiUrl = `http://127.0.0.1:${(apiServer.address() as AddressInfo).port}`;
  const portProbe = createServer();
  await new Promise<void>((resolve) => portProbe.listen(0, '127.0.0.1', resolve));
  const runnerPort = (portProbe.address() as AddressInfo).port;
  await new Promise<void>((resolve) => portProbe.close(() => resolve()));
  vi.stubEnv('FIRE_RUNNER_BASE_URL', `http://127.0.0.1:${runnerPort}`);

  // Use the real runner process, including its HTTP grid load and persistence callback.
  child = spawn(
    process.execPath,
    [
      fileURLToPath(new URL('../../../../node_modules/tsx/dist/cli.mjs', import.meta.url)),
      fileURLToPath(new URL('../../../../../fire-runner/src/index.ts', import.meta.url)),
    ],
    {
      env: {
        ...process.env,
        API_BASE_URL: apiUrl,
        FIRE_RUNNER_PORT: String(runnerPort),
        LOG_LEVEL: 'info',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  await new Promise<void>((resolve, reject) => {
    let output = '';
    const timeout = setTimeout(
      () => reject(new Error(`Runner did not become ready: ${output}`)),
      10000,
    );
    const fail = (error: Error) => {
      clearTimeout(timeout);
      reject(error);
    };
    child!.once('error', fail);
    child!.once('exit', (code) => fail(new Error(`Runner exited (${code}): ${output}`)));
    child!.stderr!.on('data', (chunk) => {
      output = (output + chunk).slice(-4000);
    });
    child!.stdout!.on('data', (chunk) => {
      output = (output + chunk).slice(-4000);
      if (output.includes('Fire grid loaded; runner ready')) {
        clearTimeout(timeout);
        resolve();
      }
    });
  });
  return { api: apiServer, land: points.rows[0].point, water: points.rows[1].point };
}

describe('fire start HTTP → real runner → ingestion → PostGIS', () => {
  it('stops propagation, preserves history and starts another fire without an old stop cancelling it', async () => {
    const { api, land, water: otherLand } = await startStack({ waterSecond: false });
    const sensor = await seedTestSensor({ code: 'FIRE-STOP-EXPOSURE', location: land.coordinates });
    const firstResponse = await request(api).post('/api/fires').send({ ignitionPoint: land });
    expect(firstResponse.status).toBe(201);
    const first = FireStartResponseSchema.parse(firstResponse.body);

    const invalid = await request(api).post('/api/fires/not-a-uuid/stop');
    expect(invalid.status).toBe(400);
    const unknown = await request(api).post('/api/fires/550e8400-e29b-41d4-a716-446655440099/stop');
    expect(unknown.status).toBe(404);
    const stillRunning = await request(api).get('/api/fires/current');
    expect(FireCurrentResponseSchema.parse(stillRunning.body)).toEqual({
      status: 'active',
      fire: first,
    });
    const exposureBeforeStop = await request(api).get('/api/fires/exposure');
    expect(exposureBeforeStop.status).toBe(200);
    expect(FireExposureResponseSchema.parse(exposureBeforeStop.body).sensors).toContainEqual(
      expect.objectContaining({ sensorId: sensor.id, distanceMetres: 0 }),
    );

    const stopped = await request(api).post(`/api/fires/${first.simulationId}/stop`);
    expect(stopped.status).toBe(200);
    expect(FireStopResponseSchema.parse(stopped.body)).toEqual({
      simulationId: first.simulationId,
    });
    const initialHistory = await db
      .select()
      .from(cellCombustions)
      .where(eq(cellCombustions.simulationId, first.simulationId))
      .orderBy(cellCombustions.cellId);
    expect(initialHistory.length).toBeGreaterThan(0);
    const idle = await request(api).get('/api/fires/current');
    expect(idle.body).toEqual({ status: 'idle' });
    const exposureAfterStop = await request(api).get('/api/fires/exposure');
    expect(exposureAfterStop.status).toBe(200);
    expect(FireExposureResponseSchema.parse(exposureAfterStop.body)).toEqual({ sensors: [] });

    const nextResponse = await request(api).post('/api/fires').send({ ignitionPoint: otherLand });
    expect(nextResponse.status).toBe(201);
    const next = FireStartResponseSchema.parse(nextResponse.body);
    expect(next.simulationId).not.toBe(first.simulationId);
    const retry = await request(api).post(`/api/fires/${first.simulationId}/stop`);
    expect(retry.status).toBe(200);
    expect(FireStopResponseSchema.parse(retry.body)).toEqual({ simulationId: first.simulationId });
    const current = await request(api).get('/api/fires/current');
    expect(FireCurrentResponseSchema.parse(current.body)).toEqual({ status: 'active', fire: next });
    const nextStopped = await request(api).post(`/api/fires/${next.simulationId}/stop`);
    expect(nextStopped.status).toBe(200);
    const allHistory = await db
      .select()
      .from(cellCombustions)
      .orderBy(cellCombustions.cellId, cellCombustions.simulationId);

    // A full exposure period passes without either stopped fire igniting a neighbour.
    await new Promise((resolve) => setTimeout(resolve, 4500));
    expect(
      await db
        .select()
        .from(cellCombustions)
        .orderBy(cellCombustions.cellId, cellCombustions.simulationId),
    ).toEqual(allHistory);
    expect(
      await db
        .select()
        .from(cellCombustions)
        .where(eq(cellCombustions.simulationId, first.simulationId))
        .orderBy(cellCombustions.cellId),
    ).toEqual(initialHistory);
    const snapshotResponse = await request(api).get(`/api/fires/${first.simulationId}/state`);
    expect(snapshotResponse.status).toBe(200);
    const snapshot = FireStateResponseSchema.parse(snapshotResponse.body);
    expect(snapshot.simulationId).toBe(first.simulationId);
    expect(snapshot.cells).toHaveLength(initialHistory.length);
  }, 20000);

  it('propagates with the chosen weather and persists the exact ignition time and fixed burn duration', async () => {
    const { api, land } = await startStack({ waterSecond: false });
    const response = await request(api)
      .post('/api/fires')
      .send({
        ignitionPoint: land,
        weatherSelection: {
          temperature: { source: 'custom', valueC: 40 },
          humidity: { source: 'custom', valuePercent: 25 },
          wind: { source: 'custom', speedKmh: 80, directionDegrees: 270 },
        },
      });
    expect(response.status).toBe(201);
    await vi.waitFor(
      async () => {
        expect(await db.select().from(cellCombustions)).toHaveLength(2);
      },
      { timeout: 8000, interval: 100 },
    );
    const rows = await db.select().from(cellCombustions).orderBy(cellCombustions.ignitedAt);
    expect(rows.map((row) => row.cellId)).toEqual([`${gridId}:0:0`, `${gridId}:1:0`]);
    expect(
      rows.every(
        (row) => row.simulationId === response.body.simulationId && row.burnDurationMs === 10000,
      ),
    ).toBe(true);
    expect(differenceInMilliseconds(rows[1].ignitedAt, rows[0].ignitedAt)).toBe(2747);
  }, 20000);
  it('returns 201 only after the runner-generated first combustion is stored', async () => {
    const { api, land } = await startStack();
    const idle = await request(api).get('/api/fires/current');
    expect(idle.status).toBe(200);
    expect(FireCurrentResponseSchema.parse(idle.body)).toEqual({ status: 'idle' });
    const weather = {
      observedAt: '2026-11-11T12:00:00.000Z',
      temperature: 20,
      humidity: 40,
      windSpeed: 15,
      windDirection: 90,
      sources: {
        temperature: 'custom',
        humidity: 'custom',
        wind: 'custom',
      },
    };
    const response = await request(api).post('/api/fires').send({ ignitionPoint: land, weather });
    expect(response.status).toBe(201);
    const result = FireStartResponseSchema.parse(response.body);
    expect(result.ignitionCellId).toBe(`${gridId}:0:0`);
    expect(result.weather).toEqual(weather);
    const rows = await db.select().from(cellCombustions);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      simulationId: result.simulationId,
      cellId: result.ignitionCellId,
      burnDurationMs: 10000,
    });
    expect(rows[0].ignitedAt.toISOString()).toBe(result.ignitedAt);
    const second = await request(api).post('/api/fires').send({ ignitionPoint: land });
    expect(second.status).toBe(409);
    expect(second.body.error).toMatchObject({ code: 'CONFLICT', requestId: expect.any(String) });
    expect(await db.select().from(cellCombustions)).toHaveLength(1);

    const currentResponse = await request(api).get('/api/fires/current');
    expect(currentResponse.status).toBe(200);
    const current = FireCurrentResponseSchema.parse(currentResponse.body);
    expect(current).toEqual({ status: 'active', fire: result });
    if (current.status !== 'active') throw new Error('Expected the confirmed fire');
    const snapshotResponse = await request(api).get(
      `/api/fires/${current.fire.simulationId}/state`,
    );
    expect(snapshotResponse.status).toBe(200);
    const snapshot = FireStateResponseSchema.parse(snapshotResponse.body);
    expect(snapshot.simulationId).toBe(result.simulationId);
    expect(snapshot.cells).toHaveLength(1);
    expect(snapshot.cells[0]?.cellId).toBe(result.ignitionCellId);
  }, 20000);

  it('resolves selected current and custom weather at the time ignition starts', async () => {
    const { api, land } = await startStack();
    const response = await request(api)
      .post('/api/fires')
      .send({
        ignitionPoint: land,
        weatherSelection: {
          temperature: { source: 'historical' },
          humidity: { source: 'custom', valuePercent: 63 },
          wind: { source: 'custom', speedKmh: 28, directionDegrees: 195 },
        },
      });

    expect(response.status).toBe(201);
    const result = FireStartResponseSchema.parse(response.body);
    expect(result.weather).toMatchObject({
      humidity: 63,
      windSpeed: 28,
      windDirection: 195,
      sources: {
        temperature: 'historical',
        humidity: 'custom',
        wind: 'custom',
      },
    });
    expect(result.weather.temperature).toEqual(expect.any(Number));
  }, 20000);

  it('allows only one of two concurrent commands', async () => {
    const { api, land } = await startStack();
    const responses = await Promise.all(
      [0, 1].map(() => request(api).post('/api/fires').send({ ignitionPoint: land })),
    );
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(await db.select().from(cellCombustions)).toHaveLength(1);
  }, 20000);

  it('rejects water and malformed coordinates without persistence', async () => {
    const { api, water } = await startStack();
    const invalid = await request(api)
      .post('/api/fires')
      .send({ ignitionPoint: { type: 'Point', coordinates: [200, 46.2] } });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      requestId: expect.any(String),
    });
    const response = await request(api).post('/api/fires').send({ ignitionPoint: water });
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('INVALID_IGNITION_LOCATION');
    expect(await db.select().from(cellCombustions)).toEqual([]);
  }, 20000);

  it('reports unavailable runner without claiming a successful start', async () => {
    const { api, land } = await startStack();
    await stopRunner();
    const response = await request(api).post('/api/fires').send({ ignitionPoint: land });
    expect(response.status).toBe(503);
    expect(response.body.error).toMatchObject({
      code: 'INTERNAL_ERROR',
      requestId: expect.any(String),
    });
    expect(await db.select().from(cellCombustions)).toEqual([]);
  }, 20000);

  it.each([
    { status: 200, body: {} },
    { status: 201, body: {} },
    {
      status: 201,
      body: {
        simulationId: '123e4567-e89b-42d3-a456-426614174000',
        ignitionCellId: 'another-cell',
        ignitedAt: '2026-11-11T12:00:00Z',
      },
    },
  ])(
    'does not report success for an invalid upstream response: %j',
    async ({ status, body }) => {
      const { api, land } = await startStack();
      // A malformed response is an external HTTP failure, not a simulated domain method.
      const upstream = createServer((_req, res) =>
        res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body)),
      );
      await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
      vi.stubEnv(
        'FIRE_RUNNER_BASE_URL',
        `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`,
      );
      try {
        const response = await request(api).post('/api/fires').send({ ignitionPoint: land });
        expect(response.status).toBe(503);
        expect(response.body.error.code).toBe('INTERNAL_ERROR');
        expect(await db.select().from(cellCombustions)).toEqual([]);
      } finally {
        await new Promise<void>((resolve) => {
          upstream.close(() => resolve());
          upstream.closeAllConnections();
        });
      }
    },
    20000,
  );
});
