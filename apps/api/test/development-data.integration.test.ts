import { describe, expect, inject, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { db, sensors, telemetry, seedTestSensor } from './support/test-db.js';
import { createFireGridConfig } from './support/fire-grid.js';
import { prepareDevelopmentData } from '../src/platform/database/prepare-dev.js';
import { seedDatabase } from '../src/platform/database/seed.js';
import { generateFireGrid } from '../src/modules/fires/database.js';
import { cellCombustions, fireCells } from '../src/modules/fires/schema.js';
import { alerts } from '../src/modules/alerts/schema.js';

const gridId = 'mt-utm18-50m-osm-v1';
const instant = new Date('2026-11-11T12:00:00.000Z');

describe('non-destructive development data preparation', () => {
  it('prepares an empty database through the startup CLI', async () => {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [
        fileURLToPath(new URL('../node_modules/tsx/dist/cli.mjs', import.meta.url)),
        fileURLToPath(new URL('../src/platform/database/prepare-dev.ts', import.meta.url)),
      ],
      { env: { ...process.env, DATABASE_URL: inject('testDatabaseUrl') } },
    );

    expect(stdout).toContain('Development data ready');
    const fleet = await db.select().from(sensors);
    expect(fleet).toHaveLength(100);
    expect(new Set(fleet.map((sensor) => sensor.code)).size).toBe(100);
    expect(await db.select().from(telemetry)).toHaveLength(100);
    const cells = await db
      .select({ isWater: fireCells.isWater })
      .from(fireCells)
      .where(eq(fireCells.gridId, gridId));
    expect(cells.length).toBeGreaterThan(500);
    expect(cells.some((cell) => cell.isWater)).toBe(true);
    expect(cells.some((cell) => !cell.isWater)).toBe(true);
    expect(await db.select().from(alerts)).toEqual([]);
    expect(await db.select().from(cellCombustions)).toEqual([]);
  }, 30000);

  it('preserves sensor IDs, disabled state, telemetry, alerts, grids and combustion histories on restart', async () => {
    const initial = await prepareDevelopmentData();
    expect(initial.sensorsSeeded).toBe(true);
    const [sensor] = await db.select().from(sensors).limit(1);
    await db.update(sensors).set({ disabledAt: instant }).where(eq(sensors.id, sensor.id));
    await db.insert(alerts).values({
      sensorId: sensor.id,
      type: 'smoke_high',
      severity: 'critical',
      measuredValue: 160,
      firstDetectedAt: instant,
      lastDetectedAt: instant,
    });
    await generateFireGrid(await createFireGridConfig('legacy-grid', 1, 1));
    const [currentCell] = await db
      .select()
      .from(fireCells)
      .where(eq(fireCells.gridId, gridId))
      .limit(1);
    await db.insert(cellCombustions).values([
      {
        simulationId: '123e4567-e89b-42d3-a456-426614174000',
        cellId: currentCell.id,
        ignitedAt: instant,
        burnDurationMs: 10000,
      },
      {
        simulationId: '123e4567-e89b-42d3-a456-426614174001',
        cellId: 'legacy-grid:0:0',
        ignitedAt: instant,
        burnDurationMs: 10000,
      },
    ]);
    const before = {
      sensors: await db.select().from(sensors).orderBy(sensors.code),
      telemetry: await db.select().from(telemetry).orderBy(telemetry.id),
      alerts: await db.select().from(alerts),
      combustions: await db.select().from(cellCombustions).orderBy(cellCombustions.simulationId),
    };

    const result = await prepareDevelopmentData();

    expect(result).toMatchObject({
      sensorsSeeded: false,
      gridId,
      insertedCount: 0,
      cellCount: initial.cellCount,
    });
    expect(await db.select().from(sensors).orderBy(sensors.code)).toEqual(before.sensors);
    expect(await db.select().from(telemetry).orderBy(telemetry.id)).toEqual(before.telemetry);
    expect(await db.select().from(alerts)).toEqual(before.alerts);
    expect(await db.select().from(cellCombustions).orderBy(cellCombustions.simulationId)).toEqual(
      before.combustions,
    );
    expect(
      await db.select().from(fireCells).where(eq(fireCells.gridId, 'legacy-grid')),
    ).toHaveLength(1);
  }, 30000);

  it('keeps a partially populated fleet instead of replacing it or recreating its telemetry', async () => {
    const existing = await seedTestSensor({
      code: 'EXISTING-SENSOR',
      location: [-74.5, 46.2],
      disabledAt: instant,
    });

    const result = await prepareDevelopmentData();

    expect(result.sensorsSeeded).toBe(false);
    expect(result.cellCount).toBeGreaterThan(0);
    expect(await db.select().from(sensors)).toEqual([existing]);
    expect(await db.select().from(telemetry)).toEqual([]);
  }, 30000);

  it('creates the fleet only once for concurrent initialization calls', async () => {
    const results = await Promise.all([
      seedDatabase({ onlyIfEmpty: true }),
      seedDatabase({ onlyIfEmpty: true }),
    ]);
    expect(results.filter((result) => result.seeded)).toHaveLength(1);
    expect(await db.select().from(sensors)).toHaveLength(100);
    expect(await db.select().from(telemetry)).toHaveLength(100);
  });

  it('retains the explicit reset behaviour of the manual sensor seed', async () => {
    const existing = await seedTestSensor();
    await seedDatabase();
    expect(await db.select().from(sensors)).toHaveLength(100);
    expect(await db.select().from(sensors).where(eq(sensors.id, existing.id))).toEqual([]);
    expect(await db.select().from(telemetry)).toHaveLength(100);
  });

  it('fails on a conflicting grid instead of replacing existing cells', async () => {
    await generateFireGrid(await createFireGridConfig(gridId, 1, 1));
    // A missing border position can now be completed legitimately; use an actual geometry conflict.
    await db.execute(sql`UPDATE ${fireCells} SET geometry = ST_Translate(geometry, 1, 0)`);
    const before = await db.execute(
      sql`SELECT id, ST_AsEWKT(geometry) AS geometry, is_water FROM ${fireCells}`,
    );

    await expect(prepareDevelopmentData()).rejects.toThrow('Grid generation conflicts');

    const after = await db.execute(
      sql`SELECT id, ST_AsEWKT(geometry) AS geometry, is_water FROM ${fireCells}`,
    );
    expect(after.rows).toEqual(before.rows);
  }, 30000);
});
