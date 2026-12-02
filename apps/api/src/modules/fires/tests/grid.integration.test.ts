import { describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { FireGridResponseSchema } from '@spyro/contracts';
import { db } from '../../../../test/support/test-db.js';
import { createFireGridConfig, metricRectangle } from '../../../../test/support/fire-grid.js';
import { findFireGridCells, generateFireGrid } from '../database.js';
import { fireCells } from '../schema.js';

describe('static fire grid persistence', () => {
  it('stores exact metric polygons and returns closed, counterclockwise GeoJSON objects', async () => {
    const config = await createFireGridConfig('test-50m');
    config.waterAreas.push(await metricRectangle(536248.25, 5114154.25, 536298.25, 5114204.25));
    await generateFireGrid(config);
    const result = await db.execute(sql`
      SELECT id, ST_SRID(geometry) AS srid, ST_Area(geometry) AS area,
        ST_IsValid(geometry) AS valid, ST_NPoints(geometry) AS points,
        ST_XMin(geometry) AS xmin, ST_YMin(geometry) AS ymin,
        ST_X(ST_Centroid(geometry)) AS x, ST_Y(ST_Centroid(geometry)) AS y
      FROM ${fireCells} ORDER BY "column"
    `);
    expect(result.rows).toEqual([
      {
        id: 'test-50m:0:0',
        srid: 32618,
        area: 2500,
        valid: true,
        points: 5,
        xmin: 536248,
        ymin: 5114154,
        x: 536273,
        y: 5114179,
      },
      {
        id: 'test-50m:1:0',
        srid: 32618,
        area: 2500,
        valid: true,
        points: 5,
        xmin: 536298,
        ymin: 5114154,
        x: 536323,
        y: 5114179,
      },
    ]);
    const cells = await findFireGridCells('test-50m');
    expect(FireGridResponseSchema.parse({ cells })).toEqual({ cells });
    expect(cells[0]).toEqual({
      cellId: 'test-50m:0:0',
      column: 0,
      row: 0,
      isWater: true,
      geometry: expect.objectContaining({ type: 'Polygon', coordinates: expect.any(Array) }),
    });
    for (const cell of cells) {
      const geometry = await db.execute(sql`
        SELECT ST_SRID(ST_GeomFromGeoJSON(${JSON.stringify(cell.geometry)})) AS srid,
          ST_IsPolygonCCW(ST_GeomFromGeoJSON(${JSON.stringify(cell.geometry)})) AS ccw,
          ST_IsClosed(ST_ExteriorRing(ST_GeomFromGeoJSON(${JSON.stringify(cell.geometry)}))) AS closed
      `);
      expect(geometry.rows).toEqual([{ srid: 4326, ccw: true, closed: true }]);
    }
  });

  it('keeps grids separate and permits sparse positions', async () => {
    await generateFireGrid(await createFireGridConfig('first-grid'));
    const sparse = await createFireGridConfig('second-grid');
    const hole = await metricRectangle(536263, 5114169, 536283, 5114189);
    sparse.boundary.coordinates.push(...hole.coordinates.map((ring) => [...ring].reverse()));

    expect(await generateFireGrid(sparse)).toEqual({ cellCount: 1, insertedCount: 1 });
    expect(await findFireGridCells('first-grid')).toHaveLength(2);
    const cells = await findFireGridCells('second-grid');
    expect(cells).toHaveLength(1);
    expect(cells[0]).toMatchObject({ cellId: 'second-grid:1:0', column: 1, row: 0 });
    expect(await findFireGridCells('unknown-grid')).toEqual([]);
    expect(FireGridResponseSchema.parse({ cells })).toEqual({ cells });
  });

  it('enforces identity, unique positions, nonnegative indices and polygon integrity in PostGIS', async () => {
    await generateFireGrid(await createFireGridConfig('test-50m'));
    const insert = (id: string, column: number, geometry: ReturnType<typeof sql>, row = 0) =>
      db.execute(sql`
      INSERT INTO ${fireCells} (id, grid_id, "column", "row", geometry, is_water)
      VALUES (${id}, 'test-50m', ${column}, ${row}, ${geometry}, false)
    `);
    const square = sql`ST_MakeEnvelope(536248, 5114154, 536298, 5114204, 32618)`;
    await expect(insert('test-50m:0:0', 2, square)).rejects.toThrow();
    await expect(insert('duplicate-position', 0, square)).rejects.toThrow();
    await expect(insert('negative-column', -1, square)).rejects.toThrow();
    await expect(insert('negative-row', 2, square, -1)).rejects.toThrow();
    await expect(
      insert('wrong-srid', 2, sql`ST_MakeEnvelope(-74.53, 46.18, -74.52, 46.19, 4326)`),
    ).rejects.toThrow();
    await expect(
      insert('empty-polygon', 2, sql`ST_GeomFromText('POLYGON EMPTY', 32618)`),
    ).rejects.toThrow();
    await expect(
      insert(
        'invalid-polygon',
        2,
        sql`ST_GeomFromText('POLYGON((0 0,50 50,0 50,50 0,0 0))', 32618)`,
      ),
    ).rejects.toThrow();
    expect(await findFireGridCells('test-50m')).toHaveLength(2);
  });
});
