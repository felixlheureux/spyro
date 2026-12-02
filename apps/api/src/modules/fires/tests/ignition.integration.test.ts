import { describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import type { GeoPoint } from '@spyro/contracts';
import { ZodError } from 'zod';
import { db } from '../../../../test/support/test-db.js';
import { cellCombustions, fireCells } from '../schema.js';
import { resolveFireIgnition } from '../service.js';

const point: GeoPoint = { type: 'Point', coordinates: [-74.5, 46.2] };
const gridId = 'mt-utm18-50m-osm-v1';

async function insertCell({
  id = 'opaque-land-id',
  grid = gridId,
  column = 0,
  isWater = false,
  center = point,
  left = -25,
  right = 25,
} = {}) {
  // Construct metric cells around an exact projected click, including shared edges.
  await db.execute(sql`
    WITH click AS (
      SELECT ST_Transform(ST_SetSRID(ST_MakePoint(
        ${center.coordinates[0]}, ${center.coordinates[1]}
      ), 4326), 32618) AS geometry
    )
    INSERT INTO ${fireCells} (id, grid_id, "column", "row", geometry, is_water)
    SELECT ${id}, ${grid}, ${column}, 0,
      ST_MakeEnvelope(ST_X(geometry) + ${left}, ST_Y(geometry) - 25,
        ST_X(geometry) + ${right}, ST_Y(geometry) + 25, 32618), ${isWater}
    FROM click
  `);
}

describe('ignition point resolution with PostGIS', () => {
  it('resolves the exact clicked land cell without creating a combustion', async () => {
    await insertCell();
    expect(await resolveFireIgnition({ ignitionPoint: point })).toBe('opaque-land-id');
    expect(await db.select().from(cellCombustions)).toEqual([]);
  });

  it('rejects water without creating a combustion', async () => {
    await insertCell({ isWater: true });
    await expect(resolveFireIgnition({ ignitionPoint: point })).rejects.toMatchObject({
      code: 'INVALID_IGNITION_LOCATION',
      statusCode: 422,
    });
    expect(await db.select().from(cellCombustions)).toEqual([]);
  });

  it('rejects an empty grid', async () => {
    await expect(resolveFireIgnition({ ignitionPoint: point })).rejects.toMatchObject({
      code: 'INVALID_IGNITION_LOCATION',
      statusCode: 422,
    });
  });

  it('rejects a gap instead of selecting the nearest cell', async () => {
    await insertCell({ left: 25, right: 75 });
    await expect(resolveFireIgnition({ ignitionPoint: point })).rejects.toMatchObject({
      code: 'INVALID_IGNITION_LOCATION',
      statusCode: 422,
    });
  });

  it('ignores legacy grids and other resolutions', async () => {
    await insertCell({ id: 'legacy', grid: 'mt-utm18-50m-v1' });
    await insertCell({ id: 'other-resolution', grid: 'mt-utm18-25m-osm-v1' });
    await expect(resolveFireIgnition({ ignitionPoint: point })).rejects.toMatchObject({
      code: 'INVALID_IGNITION_LOCATION',
      statusCode: 422,
    });
    await insertCell();
    expect(await resolveFireIgnition({ ignitionPoint: point })).toBe('opaque-land-id');
  });

  it('accepts a land cell beyond the original GPS boundary as part of the displayed grid', async () => {
    const outside: GeoPoint = { type: 'Point', coordinates: [-74.53001, 46.2] };
    await insertCell({ center: outside });
    expect(await resolveFireIgnition({ ignitionPoint: outside })).toBe('opaque-land-id');
  });

  it('accepts the monitored boundary when exactly one land cell covers it', async () => {
    const edge: GeoPoint = { type: 'Point', coordinates: [-74.53, 46.2] };
    await insertCell({ center: edge });
    expect(await resolveFireIgnition({ ignitionPoint: edge })).toBe('opaque-land-id');
  });

  it('rejects a shared cell edge instead of choosing arbitrarily', async () => {
    await insertCell({ left: -50, right: 0 });
    await insertCell({ id: 'adjacent', column: 1, left: 0, right: 50 });
    await expect(resolveFireIgnition({ ignitionPoint: point })).rejects.toMatchObject({
      code: 'INVALID_IGNITION_LOCATION',
      statusCode: 422,
    });
  });

  it('rejects ambiguity even when one of the matching cells is water', async () => {
    await insertCell({ left: -50, right: 0 });
    await insertCell({ id: 'water', column: 1, left: 0, right: 50, isWater: true });
    await expect(resolveFireIgnition({ ignitionPoint: point })).rejects.toMatchObject({
      code: 'INVALID_IGNITION_LOCATION',
      statusCode: 422,
    });
  });

  it.each([
    {},
    { ignitionPoint: { type: 'Point', coordinates: [181, 46.2] } },
    { ignitionPoint: { type: 'Point', coordinates: [-74.5, 91] } },
    { ignitionPoint: { type: 'Point', coordinates: ['-74.5', 46.2] } },
    { ignitionPoint: { type: 'Polygon', coordinates: [-74.5, 46.2] } },
  ])('rejects malformed commands: %j', async (input) => {
    await expect(resolveFireIgnition(input)).rejects.toBeInstanceOf(ZodError);
  });
});
