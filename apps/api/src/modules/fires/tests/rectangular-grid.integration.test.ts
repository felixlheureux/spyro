import { describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { db, seedTestSensor, sensors, telemetry } from '../../../../test/support/test-db.js';
import { generateFireGrid } from '../database.js';
import { loadFireGridConfiguration } from '../grid.js';
import { cellCombustions, fireCells } from '../schema.js';
import { resolveFireIgnition } from '../service.js';

describe('rectangular monitored fire grid', () => {
  it('requires water coverage for the added border centres as well as the original boundary', async () => {
    const config = await loadFireGridConfiguration();
    await expect(generateFireGrid({ ...config, waterCoverage: config.boundary })).rejects.toThrow(
      'Water dataset does not cover',
    );
    expect(await db.select().from(fireCells)).toEqual([]);
  });

  it('adds the 21 missing edge cells idempotently without changing existing data', async () => {
    const config = await loadFireGridConfiguration();
    expect(await generateFireGrid(config)).toEqual({ cellCount: 8277, insertedCount: 8277 });

    // Reproduce the previous centre-covered grid, retaining its exact persisted cells.
    const removed = await db.execute<{ id: string }>(sql`
      DELETE FROM ${fireCells}
      WHERE grid_id = ${config.gridId}
        AND NOT ST_Covers(ST_GeomFromGeoJSON(${JSON.stringify(config.boundary)}),
          ST_Transform(ST_Centroid(geometry), 4326))
      RETURNING id
    `);
    const expectedIds = [
      ...Array.from({ length: 7 }, (_, row) => `${config.gridId}:0:${row}`),
      ...Array.from({ length: 14 }, (_, column) => `${config.gridId}:${79 + column}:0`),
    ];
    expect(removed.rows.map(({ id }) => id).sort()).toEqual(expectedIds.sort());
    const before = await db.select().from(fireCells);
    expect(before).toHaveLength(8256);
    expect(before.filter((cell) => cell.isWater)).toHaveLength(644);
    const oldIds = new Set(before.map((cell) => cell.id));
    const land = before.find((cell) => !cell.isWater)!;
    await db.insert(cellCombustions).values({
      simulationId: '550e8400-e29b-41d4-a716-446655440000',
      cellId: land.id,
      ignitedAt: new Date('2026-09-01T12:00:00Z'),
      burnDurationMs: 10000,
    });
    const sensor = await seedTestSensor();
    await db
      .insert(telemetry)
      .values({ sensorId: sensor.id, observedAt: new Date('2026-09-01T12:00:00Z'), battery: 80 });
    const historyBefore = await db.select().from(cellCombustions);
    const sensorsBefore = await db.select().from(sensors);
    const telemetryBefore = await db.select().from(telemetry);

    expect(await generateFireGrid(config)).toEqual({ cellCount: 8277, insertedCount: 21 });
    expect(await generateFireGrid(config)).toEqual({ cellCount: 8277, insertedCount: 0 });
    const after = await db.select().from(fireCells);
    const byId = (a: typeof land, b: typeof land) => a.id.localeCompare(b.id);
    expect(after.filter((cell) => oldIds.has(cell.id)).sort(byId)).toEqual(before.sort(byId));
    expect(
      after
        .filter((cell) => !oldIds.has(cell.id))
        .map((cell) => cell.id)
        .sort(),
    ).toEqual(expectedIds.sort());
    expect(await db.select().from(cellCombustions)).toEqual(historyBefore);
    expect(await db.select().from(sensors)).toEqual(sensorsBefore);
    expect(await db.select().from(telemetry)).toEqual(telemetryBefore);

    const shape = await db.execute(sql`
      SELECT count(DISTINCT "column")::integer AS columns, count(DISTINCT "row")::integer AS rows,
        ST_Equals(ST_Union(geometry), ST_Envelope(ST_Collect(geometry))) AS rectangular
      FROM ${fireCells} WHERE grid_id = ${config.gridId}
    `);
    expect(shape.rows).toEqual([{ columns: 93, rows: 89, rectangular: true }]);

    const added = await db.execute<{
      id: string;
      isWater: boolean;
      longitude: number;
      latitude: number;
    }>(sql`
      SELECT id, is_water AS "isWater", ST_X(centre) AS longitude, ST_Y(centre) AS latitude
      FROM ${fireCells}
      CROSS JOIN LATERAL (SELECT ST_Transform(ST_Centroid(geometry), 4326) AS centre) AS position
      WHERE id IN (${sql.join(
        expectedIds.map((id) => sql`${id}`),
        sql`, `,
      )})
    `);
    for (const cell of added.rows) {
      const command = {
        ignitionPoint: { type: 'Point', coordinates: [cell.longitude, cell.latitude] },
      };
      if (cell.isWater) {
        await expect(resolveFireIgnition(command)).rejects.toMatchObject({
          code: 'INVALID_IGNITION_LOCATION',
        });
      } else {
        expect(await resolveFireIgnition(command)).toBe(cell.id);
      }
    }
  }, 60000);
});
