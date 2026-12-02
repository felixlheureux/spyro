import { describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { FireGridResponseSchema, type GeoPolygon } from '@spyro/contracts';
import { db, seedTestSensor, sensors, telemetry } from '../../../../test/support/test-db.js';
import { metricRectangle } from '../../../../test/support/fire-grid.js';
import { findFireGridCells, generateFireGrid } from '../database.js';
import { cellCombustions, fireCells } from '../schema.js';

async function smallGrid(gridId = 'generated-grid') {
  return {
    gridId,
    cellSizeMetres: 50,
    boundary: await metricRectangle(536248.25, 5114154.25, 536348.25, 5114254.25),
    waterAreas: [await metricRectangle(536248.25, 5114154.25, 536298.25, 5114254.25)],
  };
}

describe('local fire grid generation', () => {
  it('generates metric cells with stable indices, water classification and contract-valid GeoJSON', async () => {
    const config = await smallGrid();

    expect(await generateFireGrid(config)).toEqual({ cellCount: 4, insertedCount: 4 });

    const cells = await findFireGridCells(config.gridId);
    expect(FireGridResponseSchema.parse({ cells })).toEqual({ cells });
    expect(
      cells.map(({ cellId, column, row, isWater }) => ({ cellId, column, row, isWater })),
    ).toEqual([
      { cellId: 'generated-grid:0:0', column: 0, row: 0, isWater: true },
      { cellId: 'generated-grid:1:0', column: 1, row: 0, isWater: false },
      { cellId: 'generated-grid:0:1', column: 0, row: 1, isWater: true },
      { cellId: 'generated-grid:1:1', column: 1, row: 1, isWater: false },
    ]);

    const metricCells = await db.execute(sql`
      SELECT "column", "row", ST_SRID(geometry) AS srid,
        ST_Area(geometry) AS area, ST_IsValid(geometry) AS valid,
        ST_XMax(geometry) - ST_XMin(geometry) AS width,
        ST_YMax(geometry) - ST_YMin(geometry) AS height,
        ST_XMin(geometry) AS xmin, ST_YMin(geometry) AS ymin
      FROM ${fireCells} WHERE grid_id = ${config.gridId}
      ORDER BY "row", "column"
    `);
    expect(metricCells.rows).toEqual([
      {
        column: 0,
        row: 0,
        srid: 32618,
        area: 2500,
        valid: true,
        width: 50,
        height: 50,
        xmin: 536248,
        ymin: 5114154,
      },
      {
        column: 1,
        row: 0,
        srid: 32618,
        area: 2500,
        valid: true,
        width: 50,
        height: 50,
        xmin: 536298,
        ymin: 5114154,
      },
      {
        column: 0,
        row: 1,
        srid: 32618,
        area: 2500,
        valid: true,
        width: 50,
        height: 50,
        xmin: 536248,
        ymin: 5114204,
      },
      {
        column: 1,
        row: 1,
        srid: 32618,
        area: 2500,
        valid: true,
        width: 50,
        height: 50,
        xmin: 536298,
        ymin: 5114204,
      },
    ]);

    for (const cell of cells) {
      const geometry = await db.execute(sql`
        SELECT ST_SRID(ST_GeomFromGeoJSON(${JSON.stringify(cell.geometry)})) AS srid,
          ST_IsPolygonCCW(ST_GeomFromGeoJSON(${JSON.stringify(cell.geometry)})) AS ccw,
          ST_IsClosed(ST_ExteriorRing(ST_GeomFromGeoJSON(${JSON.stringify(cell.geometry)}))) AS closed
      `);
      expect(geometry.rows).toEqual([{ srid: 4326, ccw: true, closed: true }]);
    }
  });

  it('uses the requested cell size instead of a fixed 50 metre resolution', async () => {
    const config = await smallGrid('resolution-50');
    expect(await generateFireGrid(config)).toEqual({ cellCount: 4, insertedCount: 4 });
    expect(
      await generateFireGrid({ ...config, gridId: 'resolution-25', cellSizeMetres: 25 }),
    ).toEqual({ cellCount: 16, insertedCount: 16 });

    expect(await findFireGridCells('resolution-50')).toHaveLength(4);
    expect(await findFireGridCells('resolution-25')).toHaveLength(16);

    const dimensions = await db.execute(sql`
      SELECT bool_and(ST_Area(geometry) = 625) AS correct_area,
        bool_and(ST_XMax(geometry) - ST_XMin(geometry) = 25) AS correct_width,
        bool_and(ST_YMax(geometry) - ST_YMin(geometry) = 25) AS correct_height
      FROM ${fireCells} WHERE grid_id = 'resolution-25'
    `);
    expect(dimensions.rows).toEqual([
      { correct_area: true, correct_width: true, correct_height: true },
    ]);
  });

  it('includes centres exactly on a boundary and classifies a shoreline centre as water', async () => {
    const config = await smallGrid('boundary-grid');
    const centre = await db.execute<{ longitude: number; latitude: number }>(sql`
      SELECT ST_X(point) AS longitude, ST_Y(point) AS latitude
      FROM (
        SELECT ST_Transform(ST_SetSRID(ST_MakePoint(536273, 5114179), 32618), 4326) AS point
      ) AS centre
    `);
    const { longitude, latitude } = centre.rows[0];
    const ring: GeoPolygon['coordinates'][number] = [
      [longitude - 0.0001, latitude - 0.0001],
      [longitude - 0.0001, latitude + 0.0001],
      [longitude, latitude + 0.0001],
      [longitude, latitude - 0.0001],
      [longitude - 0.0001, latitude - 0.0001],
    ];

    // A hole keeps the outer extent and grid origin unchanged. Its edge and
    // the water polygon share the centre's exact longitude from PostGIS.
    const boundary: GeoPolygon = {
      type: 'Polygon',
      coordinates: [...config.boundary.coordinates, ring],
    };
    const water: GeoPolygon = { type: 'Polygon', coordinates: [ring] };
    const point = sql`ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)`;
    const relations = await db.execute(sql`
      SELECT
        ST_Covers(ST_GeomFromGeoJSON(${JSON.stringify(boundary)}), ${point}) AS boundary_covers,
        ST_Contains(ST_GeomFromGeoJSON(${JSON.stringify(boundary)}), ${point}) AS boundary_contains,
        ST_Covers(ST_GeomFromGeoJSON(${JSON.stringify(water)}), ${point}) AS water_covers,
        ST_Contains(ST_GeomFromGeoJSON(${JSON.stringify(water)}), ${point}) AS water_contains
    `);
    expect(relations.rows).toEqual([
      {
        boundary_covers: true,
        boundary_contains: false,
        water_covers: true,
        water_contains: false,
      },
    ]);

    expect(await generateFireGrid({ ...config, boundary, waterAreas: [water] })).toEqual({
      cellCount: 4,
      insertedCount: 4,
    });
    const cells = await findFireGridCells(config.gridId);
    expect(cells.find((cell) => cell.cellId === 'boundary-grid:0:0')).toMatchObject({
      column: 0,
      row: 0,
      isWater: true,
    });
    expect(cells.filter((cell) => cell.isWater)).toHaveLength(1);
  });

  it('keeps islands dry without duplicating cells covered by overlapping water polygons', async () => {
    const config = await smallGrid('island-grid');
    const island = await metricRectangle(536268, 5114174, 536278, 5114184);
    const lake: GeoPolygon = {
      type: 'Polygon',
      coordinates: [...config.boundary.coordinates, island.coordinates[0]],
    };

    expect(await generateFireGrid({ ...config, waterAreas: [lake, lake] })).toEqual({
      cellCount: 4,
      insertedCount: 4,
    });
    const cells = await findFireGridCells(config.gridId);
    expect(cells.find((cell) => cell.cellId === 'island-grid:0:0')?.isWater).toBe(false);
    expect(cells.filter((cell) => cell.isWater)).toHaveLength(3);
  });

  it('reuses identical cells without changing other grids or existing monitoring and combustion data', async () => {
    const sensor = await seedTestSensor();
    await db.insert(telemetry).values({
      sensorId: sensor.id,
      observedAt: new Date('2026-09-01T12:00:00Z'),
      battery: 80,
    });
    const config = await smallGrid('preserved-grid');
    await generateFireGrid(config);
    await generateFireGrid({ ...config, gridId: 'other-grid' });
    await db.insert(cellCombustions).values({
      simulationId: '550e8400-e29b-41d4-a716-446655440000',
      cellId: 'preserved-grid:0:0',
      ignitedAt: new Date('2026-09-01T12:00:00Z'),
      burnDurationMs: 10000,
    });

    const sensorBefore = await db.select().from(sensors);
    const telemetryBefore = await db.select().from(telemetry);
    const combustionsBefore = await db.select().from(cellCombustions);
    const gridBefore = await findFireGridCells(config.gridId);
    const otherGridBefore = await findFireGridCells('other-grid');

    expect(await generateFireGrid(config)).toEqual({ cellCount: 4, insertedCount: 0 });
    expect(await findFireGridCells(config.gridId)).toEqual(gridBefore);
    expect(await findFireGridCells('other-grid')).toEqual(otherGridBefore);
    expect(await db.select().from(sensors)).toEqual(sensorBefore);
    expect(await db.select().from(telemetry)).toEqual(telemetryBefore);
    expect(await db.select().from(cellCombustions)).toEqual(combustionsBefore);
  });

  it('rolls back new positions when an existing grid changes water, geometry or extent', async () => {
    const config = await smallGrid('conflicting-grid');
    await generateFireGrid(config);
    const before = await findFireGridCells(config.gridId);

    const expandedBoundary = await metricRectangle(536248.25, 5114154.25, 536398.25, 5114254.25);
    await expect(
      generateFireGrid({ ...config, boundary: expandedBoundary, waterAreas: [] }),
    ).rejects.toThrow('Grid generation conflicts');
    expect(await findFireGridCells(config.gridId)).toEqual(before);

    const shiftedBoundary = await metricRectangle(536249.25, 5114154.25, 536399.25, 5114254.25);
    await expect(generateFireGrid({ ...config, boundary: shiftedBoundary })).rejects.toThrow(
      'Grid generation conflicts',
    );
    expect(await findFireGridCells(config.gridId)).toEqual(before);

    const smallerBoundary = await metricRectangle(536248.25, 5114154.25, 536298.25, 5114254.25);
    await expect(generateFireGrid({ ...config, boundary: smallerBoundary })).rejects.toThrow(
      'Grid generation conflicts',
    );
    expect(await findFireGridCells(config.gridId)).toEqual(before);
  });

  it('rejects invalid polygons and generation parameters without storing cells', async () => {
    const config = await smallGrid('invalid-grid');
    const crossedPolygon: GeoPolygon = {
      type: 'Polygon',
      coordinates: [
        [
          [-74.5, 46.2],
          [-74.499, 46.201],
          [-74.5, 46.201],
          [-74.499, 46.2],
          [-74.5, 46.2],
        ],
      ],
    };

    await expect(generateFireGrid({ ...config, boundary: crossedPolygon })).rejects.toThrow(
      'Grid boundary and water areas must be valid, nonempty polygons',
    );
    expect(await db.select().from(fireCells)).toEqual([]);

    await expect(generateFireGrid({ ...config, waterAreas: [crossedPolygon] })).rejects.toThrow(
      'Grid boundary and water areas must be valid, nonempty polygons',
    );
    expect(await db.select().from(fireCells)).toEqual([]);

    await expect(generateFireGrid({ ...config, cellSizeMetres: 0 })).rejects.toThrow();
    await expect(generateFireGrid({ ...config, cellSizeMetres: 0.5 })).rejects.toThrow();
    await expect(generateFireGrid({ ...config, gridId: '   ' })).rejects.toThrow();
    expect(await db.select().from(fireCells)).toEqual([]);
  });

  it('rejects a boundary containing no cell centres without storing cells', async () => {
    const config = await smallGrid('empty-grid');
    const boundary = await metricRectangle(536248.25, 5114154.25, 536249.25, 5114155.25);

    await expect(generateFireGrid({ ...config, boundary })).rejects.toThrow(
      'Grid boundary contains no cell centres',
    );
    expect(await db.select().from(fireCells)).toEqual([]);
  });

  it('requires the declared water coverage to contain the complete grid boundary', async () => {
    const config = await smallGrid('covered-grid');
    const partialCoverage = await metricRectangle(536248.25, 5114154.25, 536298.25, 5114254.25);

    await expect(generateFireGrid({ ...config, waterCoverage: partialCoverage })).rejects.toThrow(
      'Water dataset does not cover the grid boundary',
    );
    expect(await db.select().from(fireCells)).toEqual([]);
    expect(await generateFireGrid({ ...config, waterCoverage: config.boundary })).toEqual({
      cellCount: 4,
      insertedCount: 4,
    });
  });
});
