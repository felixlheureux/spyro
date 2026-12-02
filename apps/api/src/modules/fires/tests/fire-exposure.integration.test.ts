import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { sql } from 'drizzle-orm';
import { FireExposureResponseSchema, type FireCurrentResponse } from '@spyro/contracts';
import { createTestApp } from '../../../../test/support/test-app.js';
import { createFireGridConfig } from '../../../../test/support/fire-grid.js';
import { db, seedTestSensor } from '../../../../test/support/test-db.js';
import { generateFireGrid } from '../database.js';
import { cellCombustions } from '../schema.js';

const app = createTestApp();
const gridId = 'fire-exposure-grid';
const simulationId = '123e4567-e89b-42d3-a456-426614174000';
const previousSimulationId = '123e4567-e89b-42d3-a456-426614174001';
// Grid origin: createFireGridConfig's boundary minimum rounded down to metres; 50 m cells.
const origin = { x: 536248, y: 5114154 };

function runnerReports(status: FireCurrentResponse['status']) {
  const body: FireCurrentResponse =
    status === 'active'
      ? {
          status,
          fire: {
            simulationId,
            ignitionCellId: `${gridId}:0:0`,
            ignitedAt: '2026-11-11T12:00:00.000Z',
            weather: {
              observedAt: '2026-11-11T12:00:00.000Z',
              temperature: 20,
              humidity: 50,
              windSpeed: 0,
              windDirection: 0,
              sources: { temperature: 'historical', humidity: 'historical', wind: 'historical' },
            },
          },
        }
      : { status };
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(body));
}

afterEach(() => vi.restoreAllMocks());

// Seeds through the application insert path, from a projected position in metres.
async function insertSensorAt(code: string, x: number, y: number) {
  const point = await db.execute<{ longitude: number; latitude: number }>(sql`
    SELECT ST_X(geometry) AS longitude, ST_Y(geometry) AS latitude
    FROM ST_Transform(ST_SetSRID(ST_MakePoint(${x}, ${y}), 32618), 4326) AS geometry
  `);
  const { longitude, latitude } = point.rows[0];
  return (await seedTestSensor({ code, location: [longitude, latitude] })).id;
}

async function insertCombustion(
  cellId: string,
  secondsAgo: number,
  burnDurationMs: number,
  fireId = simulationId,
) {
  await db.execute(sql`
    INSERT INTO ${cellCombustions} (simulation_id, cell_id, ignited_at, burn_duration_ms)
    VALUES (${fireId}, ${cellId},
      CURRENT_TIMESTAMP - make_interval(secs => ${secondsAgo}), ${burnDurationMs})
  `);
}

describe('Fire exposure API integration flow', () => {
  it('returns no sensors while no cell burns', async () => {
    runnerReports('active');
    await generateFireGrid(await createFireGridConfig(gridId, 2, 1));
    await insertSensorAt('EXPOSURE-IDLE', origin.x + 25, origin.y + 25);
    await insertCombustion(`${gridId}:0:0`, 120, 1000);

    const response = await request(app).get('/api/fires/exposure');

    expect(response.status).toBe(200);
    expect(FireExposureResponseSchema.parse(response.body)).toEqual({ sensors: [] });
  });

  it.each(['idle', 'starting'] as const)(
    'returns no exposure when the runner reports %s even if a cell is still burning in history',
    async (status) => {
      runnerReports(status);
      await generateFireGrid(await createFireGridConfig(gridId, 1, 1));
      await insertSensorAt('EXPOSURE-STOPPED', origin.x + 25, origin.y + 25);
      await insertCombustion(`${gridId}:0:0`, 1, 60000);

      const response = await request(app).get('/api/fires/exposure');

      expect(response.status).toBe(200);
      expect(FireExposureResponseSchema.parse(response.body)).toEqual({ sensors: [] });
    },
  );

  it('reports an error if the runner cannot confirm whether a fire is active', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 503 }));

    const response = await request(app).get('/api/fires/exposure');

    expect(response.status).toBe(503);
    expect(response.body.error).toMatchObject({ code: 'INTERNAL_ERROR' });
  });

  it('measures each sensor to the nearest burning cell edge and ignores burned cells', async () => {
    runnerReports('active');
    await generateFireGrid(await createFireGridConfig(gridId, 2, 1));
    const inside = await insertSensorAt('EXPOSURE-INSIDE', origin.x + 25, origin.y + 25);
    // 150 m east of the burning cell, but only 100 m from the burned one.
    const away = await insertSensorAt('EXPOSURE-AWAY', origin.x + 200, origin.y + 25);
    await insertCombustion(`${gridId}:0:0`, 1, 60000);
    await insertCombustion(`${gridId}:1:0`, 120, 1000);

    const response = await request(app).get('/api/fires/exposure');

    expect(response.status).toBe(200);
    const { sensors: exposures } = FireExposureResponseSchema.parse(response.body);
    const exposureOf = (sensorId: string) =>
      exposures.find((exposure) => exposure.sensorId === sensorId);
    expect(exposures).toHaveLength(2);
    expect(exposureOf(inside)).toMatchObject({ distanceMetres: 0, weightedBurningCells: 1 });
    expect(exposureOf(away)?.distanceMetres).toBeCloseTo(150, 3);
    // Halved every 75 m: 0.5^2.
    expect(exposureOf(away)?.weightedBurningCells).toBeCloseTo(0.25, 3);
  });

  it('adds up burning cells from the active fire only', async () => {
    runnerReports('active');
    await generateFireGrid(await createFireGridConfig(gridId, 2, 1));
    // Inside the first cell, 25 m from the second.
    const sensorId = await insertSensorAt('EXPOSURE-SUM', origin.x + 25, origin.y + 25);
    await insertCombustion(`${gridId}:0:0`, 1, 60000);
    await insertCombustion(`${gridId}:1:0`, 1, 60000);
    await insertCombustion(`${gridId}:0:0`, 1, 60000, previousSimulationId);

    const response = await request(app).get('/api/fires/exposure');

    expect(response.status).toBe(200);
    const [exposure] = FireExposureResponseSchema.parse(response.body).sensors;
    expect(exposure).toMatchObject({ sensorId, distanceMetres: 0 });
    expect(exposure.weightedBurningCells).toBeCloseTo(1 + 0.5 ** (25 / 75), 3);
  });
});
