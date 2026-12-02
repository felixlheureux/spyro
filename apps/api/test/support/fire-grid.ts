import { sql } from 'drizzle-orm';
import type { GeoPolygon } from '@spyro/contracts';
import { db } from './test-db.js';

export async function metricRectangle(
  xmin: number,
  ymin: number,
  xmax: number,
  ymax: number,
): Promise<GeoPolygon> {
  const result = await db.execute<{ geometry: GeoPolygon }>(sql`
    SELECT ST_AsGeoJSON(ST_Transform(
      ST_MakeEnvelope(${xmin}, ${ymin}, ${xmax}, ${ymax}, 32618), 4326
    ), 15)::jsonb AS geometry
  `);

  return result.rows[0].geometry;
}

export async function createFireGridConfig(
  gridId: string,
  columns = 2,
  rows = 1,
  cellSizeMetres = 50,
) {
  // Keep the projected bounds away from integer rounding when transformed back.
  const xmin = 536248.25;
  const ymin = 5114154.25;
  const waterAreas: GeoPolygon[] = [];

  return {
    gridId,
    cellSizeMetres,
    boundary: await metricRectangle(
      xmin,
      ymin,
      xmin + columns * cellSizeMetres,
      ymin + rows * cellSizeMetres,
    ),
    waterAreas,
  };
}
