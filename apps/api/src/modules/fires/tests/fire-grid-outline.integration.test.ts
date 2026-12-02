import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { and, eq, sql } from 'drizzle-orm';
import { FireGridOutlineResponseSchema, type FireGridOutlineGeometry } from '@spyro/contracts';
import { createTestApp } from '../../../../test/support/test-app.js';
import { createFireGridConfig, metricRectangle } from '../../../../test/support/fire-grid.js';
import { db } from '../../../../test/support/test-db.js';
import { generateFireGrid } from '../database.js';
import { fireCells } from '../schema.js';

const app = createTestApp();
const gridId = 'mt-utm18-50m-osm-v1';
const outlineUrl = '/api/fires/grid/outline';
const x = 536248;
const y = 5114154;

async function readOutline() {
  const response = await request(app).get(outlineUrl);
  expect(response.status).toBe(200);
  return FireGridOutlineResponseSchema.parse(response.body).geometry;
}

// Compare in metres with a tolerance for the GeoJSON's nine decimal places.
async function expectOutline(geometry: FireGridOutlineGeometry | null, expectedWkt: string) {
  expect(geometry).not.toBeNull();
  const result = await db.execute<{ distance: number; length: number; expectedLength: number }>(sql`
    WITH shapes AS (
      SELECT ST_Transform(ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(geometry)}), 4326), 32618)
        AS actual,
        ST_GeomFromText(${expectedWkt}, 32618) AS expected
    )
    SELECT ST_HausdorffDistance(actual, expected) AS distance,
      ST_Length(actual) AS length, ST_Length(expected) AS "expectedLength"
    FROM shapes
  `);
  expect(result.rows[0].distance).toBeLessThan(0.001);
  expect(result.rows[0].length).toBeCloseTo(result.rows[0].expectedLength, 2);
}

function rectangleRing(xmin: number, ymin: number, width: number, height: number) {
  return `(${xmin} ${ymin}, ${xmin + width} ${ymin}, ${xmin + width} ${ymin + height}, ${xmin} ${ymin + height}, ${xmin} ${ymin})`;
}

describe('Fire grid outline API integration flow', () => {
  it('merges land and water cells without internal borders or changing the grid', async () => {
    const config = await createFireGridConfig(gridId);
    config.waterAreas.push(await metricRectangle(x + 0.25, y + 0.25, x + 50.25, y + 50.25));
    await generateFireGrid(config);
    const before = await request(app).get('/api/fires/grid');
    expect(before.body.cells.map((cell: { isWater: boolean }) => cell.isWater)).toEqual([
      true,
      false,
    ]);

    const geometry = await readOutline();

    expect(geometry?.coordinates).toHaveLength(1);
    await expectOutline(geometry, `MULTILINESTRING (${rectangleRing(x, y, 100, 50)})`);
    expect((await request(app).get('/api/fires/grid')).body).toEqual(before.body);
  });

  it('follows stepped cell edges rather than replacing them with a bounding rectangle', async () => {
    await generateFireGrid(await createFireGridConfig(gridId, 2, 2));
    await db.delete(fireCells).where(eq(fireCells.id, `${gridId}:1:1`));

    await expectOutline(
      await readOutline(),
      `MULTILINESTRING ((${x} ${y}, ${x + 100} ${y}, ${x + 100} ${y + 50}, ${x + 50} ${y + 50}, ${x + 50} ${y + 100}, ${x} ${y + 100}, ${x} ${y}))`,
    );
  });

  it('does not draw an internal hole as an outer border', async () => {
    await generateFireGrid(await createFireGridConfig(gridId, 3, 3));
    await db.delete(fireCells).where(eq(fireCells.id, `${gridId}:1:1`));

    const geometry = await readOutline();

    expect(geometry?.coordinates).toHaveLength(1);
    await expectOutline(geometry, `MULTILINESTRING (${rectangleRing(x, y, 150, 150)})`);
  });

  it('keeps a separate outline for disconnected parts of the grid', async () => {
    await generateFireGrid(await createFireGridConfig(gridId, 3, 1));
    await db.delete(fireCells).where(and(eq(fireCells.gridId, gridId), eq(fireCells.column, 1)));

    const geometry = await readOutline();

    expect(geometry?.coordinates).toHaveLength(2);
    await expectOutline(
      geometry,
      `MULTILINESTRING (${rectangleRing(x, y, 50, 50)}, ${rectangleRing(x + 100, y, 50, 50)})`,
    );
  });

  it('excludes old grids and alternative resolutions', async () => {
    await generateFireGrid(await createFireGridConfig(gridId, 1, 1));
    await generateFireGrid(await createFireGridConfig('mt-utm18-50m-v1', 3, 3));
    await generateFireGrid(await createFireGridConfig('mt-utm18-25m-osm-v1', 8, 8, 25));

    await expectOutline(await readOutline(), `MULTILINESTRING (${rectangleRing(x, y, 50, 50)})`);
  });

  it('returns null when the current grid is absent, even if an old grid exists', async () => {
    await generateFireGrid(await createFireGridConfig('mt-utm18-50m-v1'));

    expect(await readOutline()).toBeNull();
  });
});
