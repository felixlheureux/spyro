import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type {
  FireCell,
  FireExposureResponse,
  FireCellState,
  FireGridOutlineResponse,
  FireStateResponse,
  GeoPoint,
  GeoPolygon,
  FireCombustionBatchRequest,
} from '@spyro/contracts';
import { db } from '../../platform/database/index.js';
import { fireCells, fireCellStates, cellCombustions } from './schema.js';
import { sensors } from '../sensors/schema.js';
import { AppError } from '../../platform/errors/index.js';
import { FireGridGenerationSchema } from './grid.js';

export async function insertFireCombustions(gridId: string, batch: FireCombustionBatchRequest) {
  return db.transaction(async (transaction) => {
    const cells = await transaction
      .select({ id: fireCells.id, isWater: fireCells.isWater })
      .from(fireCells)
      .where(
        and(
          eq(fireCells.gridId, gridId),
          inArray(
            fireCells.id,
            batch.items.map((item) => item.cellId),
          ),
        ),
      );
    if (cells.length !== batch.items.length || cells.some((cell) => cell.isWater)) {
      throw new AppError(
        'INVALID_IGNITION_LOCATION',
        422,
        'Combustions require current land cells.',
      );
    }

    let processedCount = 0;
    for (const item of batch.items) {
      // Keep PostgreSQL timestamp precision, including identical retries.
      const inserted = await transaction.execute(sql`
        INSERT INTO ${cellCombustions} (simulation_id, cell_id, ignited_at, burn_duration_ms)
        VALUES (${item.simulationId}, ${item.cellId}, ${item.ignitedAt}::timestamptz, ${item.burnDurationMs})
        ON CONFLICT DO NOTHING RETURNING cell_id
      `);
      if (inserted.rows.length > 0) {
        processedCount += 1;
      } else {
        const identical = await transaction.execute(sql`
          SELECT 1 FROM ${cellCombustions}
          WHERE simulation_id = ${item.simulationId} AND cell_id = ${item.cellId}
            AND ignited_at = ${item.ignitedAt}::timestamptz
            AND burn_duration_ms = ${item.burnDurationMs}
        `);
        if (identical.rows.length === 0) {
          throw new AppError('CONFLICT', 409, 'Conflicting combustion already exists.');
        }
      }
    }
    const clock = await transaction.execute<{ ingestedAt: string }>(sql`
      SELECT to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC',
        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "ingestedAt"
    `);
    return {
      simulationId: batch.items[0].simulationId,
      processedCount,
      ingestedAt: clock.rows[0].ingestedAt,
    };
  });
}

export async function findIgnitionCells(gridId: string, point: GeoPoint) {
  const location = sql`ST_SetSRID(ST_MakePoint(${point.coordinates[0]}, ${point.coordinates[1]}), 4326)`;

  return (
    db
      .select({ cellId: fireCells.id, isWater: fireCells.isWater })
      .from(fireCells)
      .where(
        sql`
      ${fireCells.gridId} = ${gridId}
      AND ST_Covers(${fireCells.geometry}, ST_Transform(${location}, 32618))
    `,
      )
      // Two matches are enough to reject a shared edge or overlapping cells.
      .limit(2)
  );
}

export async function generateFireGrid(input: unknown) {
  const config = FireGridGenerationSchema.parse(input);
  const boundary = JSON.stringify(config.boundary);
  const waterAreas = JSON.stringify(config.waterAreas);
  const size = config.cellSizeMetres;

  const source = sql`
    WITH area AS (
      SELECT ST_GeomFromGeoJSON(${boundary}) AS boundary
    ), projected AS (
      SELECT boundary, ST_Transform(boundary, 32618) AS geometry FROM area
    ), extent AS (
      SELECT *, floor(ST_XMin(geometry)) AS origin_x, floor(ST_YMin(geometry)) AS origin_y
      FROM projected
    ), candidates AS (
      SELECT c.column_index AS "column", r.row_index AS "row", boundary,
        ST_MakeEnvelope(
          origin_x + c.column_index * ${size}, origin_y + r.row_index * ${size},
          origin_x + (c.column_index + 1) * ${size},
          origin_y + (r.row_index + 1) * ${size}, 32618
        ) AS geometry
      FROM extent
      CROSS JOIN LATERAL generate_series(
        0, ceil((ST_XMax(geometry) - origin_x) / ${size})::integer - 1
      ) AS c(column_index)
      CROSS JOIN LATERAL generate_series(
        0, ceil((ST_YMax(geometry) - origin_y) / ${size})::integer - 1
      ) AS r(row_index)
    ), centres AS (
      SELECT *, ST_Transform(ST_Centroid(geometry), 4326) AS centre FROM candidates
    ), retained_extent AS (
      SELECT min("column") AS min_column, max("column") AS max_column,
        min("row") AS min_row, max("row") AS max_row
      FROM centres WHERE ST_Covers(boundary, centre)
    ), rectangular_centres AS (
      SELECT centres.* FROM centres CROSS JOIN retained_extent
      WHERE "column" BETWEEN min_column AND max_column
        AND "row" BETWEEN min_row AND max_row
    -- Decode each water polygon once, rather than again for every cell centre.
    ), water AS MATERIALIZED (
      SELECT ST_GeomFromGeoJSON(value::text) AS geometry
      FROM jsonb_array_elements(${waterAreas}::jsonb)
    ), source AS (
      SELECT ${config.gridId} || ':' || "column" || ':' || "row" AS id,
        ${config.gridId}::text AS grid_id, "column", "row", geometry,
        EXISTS(SELECT 1 FROM water WHERE ST_Covers(water.geometry, centre)) AS is_water
      FROM rectangular_centres
    )
  `;

  return db.transaction(async (transaction) => {
    // Serialize whole-grid comparisons, including generations with disjoint cells.
    await transaction.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${config.gridId}, 0))`,
    );
    const validation = await transaction.execute<{ valid: boolean }>(sql`
      SELECT bool_and(ST_IsValid(geometry) AND NOT ST_IsEmpty(geometry)) AS valid
      FROM (
        SELECT ST_GeomFromGeoJSON(value::text) AS geometry
        FROM jsonb_array_elements(${JSON.stringify([
          config.boundary,
          ...config.waterAreas,
          ...(config.waterCoverage ? [config.waterCoverage] : []),
        ])}::jsonb)
      ) AS polygons
    `);
    if (!validation.rows[0].valid) {
      throw new Error('Grid boundary and water areas must be valid, nonempty polygons');
    }
    if (config.waterCoverage) {
      const coverage = await transaction.execute<{ covered: boolean }>(sql`
        ${source}
        SELECT ST_Covers(ST_GeomFromGeoJSON(${JSON.stringify(config.waterCoverage)}),
          ST_GeomFromGeoJSON(${boundary})) AND NOT EXISTS (
            SELECT 1 FROM rectangular_centres
            WHERE NOT ST_Covers(ST_GeomFromGeoJSON(${JSON.stringify(config.waterCoverage)}), centre)
          ) AS covered
      `);
      if (!coverage.rows[0].covered) {
        throw new Error('Water dataset does not cover the grid boundary and all cell centres');
      }
    }

    const inserted = await transaction.execute(sql`
      ${source}
      INSERT INTO ${fireCells} (id, grid_id, "column", "row", geometry, is_water)
      SELECT id, grid_id, "column", "row", geometry, is_water FROM source
      ON CONFLICT DO NOTHING
      RETURNING id
    `);

    // A changed boundary must also reject old cells absent from the new result.
    // Existing grids and their combustion history are never silently rewritten.
    const result = await transaction.execute<{ cellCount: number; conflictId: string | null }>(sql`
      ${source}
      SELECT count(source.id)::integer AS "cellCount",
        min(COALESCE(source.id, existing.id)) FILTER (WHERE
          source.id IS NULL OR existing.id IS NULL
          OR existing.grid_id IS DISTINCT FROM source.grid_id
          OR existing."column" IS DISTINCT FROM source."column"
          OR existing."row" IS DISTINCT FROM source."row"
          OR existing.is_water IS DISTINCT FROM source.is_water
          OR NOT ST_Equals(existing.geometry, source.geometry)
        ) AS "conflictId"
      FROM source
      FULL JOIN (SELECT * FROM ${fireCells} WHERE grid_id = ${config.gridId}) AS existing
        ON existing.id = source.id
    `);
    const { cellCount, conflictId } = result.rows[0];
    if (conflictId !== null) {
      throw new Error(`Grid generation conflicts with an existing cell: ${conflictId}`);
    }
    if (cellCount === 0) throw new Error('Grid boundary contains no cell centres');
    return { cellCount, insertedCount: inserted.rows.length };
  });
}

export async function findFireGridCells(gridId: string): Promise<FireCell[]> {
  return db
    .select({
      cellId: fireCells.id,
      column: fireCells.column,
      row: fireCells.row,
      geometry: sql<GeoPolygon>`ST_AsGeoJSON(
        ST_ForcePolygonCCW(ST_Transform(${fireCells.geometry}, 4326)), 9, 0
      )::jsonb`,
      isWater: fireCells.isWater,
    })
    .from(fireCells)
    .where(eq(fireCells.gridId, gridId))
    .orderBy(asc(fireCells.row), asc(fireCells.column));
}

export async function findFireGridOutline(gridId: string): Promise<FireGridOutlineResponse> {
  const result = await db.execute<FireGridOutlineResponse>(sql`
    WITH merged AS (
      SELECT ST_Union(${fireCells.geometry}) AS geometry
      FROM ${fireCells}
      WHERE ${fireCells.gridId} = ${gridId}
    ), exterior_rings AS (
      SELECT ST_ExteriorRing(component.geom) AS geometry
      FROM merged
      CROSS JOIN LATERAL ST_Dump(merged.geometry) AS component
    )
    SELECT ST_AsGeoJSON(
      ST_Transform(ST_Multi(ST_Collect(geometry)), 4326), 9, 0
    )::jsonb AS geometry
    FROM exterior_rings
  `);

  return result.rows[0];
}

export async function findFireState(simulationId: string): Promise<FireStateResponse> {
  return db.transaction(async (transaction) => {
    // Keep database precision and the same transaction clock as the view,
    // including when no combustion is visible.
    const clock = await transaction.execute<{ asOf: string }>(sql`
      SELECT to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC',
        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "asOf"
    `);
    const cells = await transaction
      .select({
        cellId: sql<string>`${fireCellStates.cellId}`,
        geometry: sql<GeoPolygon>`${fireCellStates.geometry}`,
        state: sql<FireCellState>`${fireCellStates.state}`,
      })
      .from(fireCellStates)
      .where(eq(fireCellStates.simulationId, simulationId))
      .orderBy(asc(fireCellStates.cellId));
    return { simulationId, asOf: clock.rows[0].asOf, cells };
  });
}

// Smoke from each burning cell disperses with distance; the worker owns the emission.
const SMOKE_HALF_DISTANCE_METRES = 75;

export async function findSensorFireExposure(simulationId: string): Promise<FireExposureResponse> {
  return db.transaction(async (transaction) => {
    // The planner overestimates ST_Distance, and JIT compilation then costs more than the query.
    await transaction.execute(sql`SET LOCAL jit = off`);
    // Per-sensor aggregates avoid sorting every sensor-cell pair.
    const result = await transaction.execute<{
      sensorId: string;
      distanceMetres: number;
      weightedBurningCells: number;
    }>(sql`
      WITH burning AS MATERIALIZED (
        SELECT ${fireCells.geometry} AS geometry
        FROM ${fireCellStates}
        JOIN ${fireCells} ON ${fireCells.id} = ${fireCellStates.cellId}
        WHERE ${fireCellStates.state} = 'burning'
          AND ${fireCellStates.simulationId} = ${simulationId}
      ), projected_sensors AS MATERIALIZED (
        -- Sensor points are stored as longitude/latitude without an SRID.
        SELECT ${sensors.id} AS id,
          ST_Transform(ST_SetSRID(${sensors.location}, 4326), 32618) AS location
        FROM ${sensors}
      )
      SELECT projected_sensors.id AS "sensorId", exposure.distance AS "distanceMetres",
        exposure.weighted AS "weightedBurningCells"
      FROM projected_sensors
      CROSS JOIN LATERAL (
        SELECT min(distance) AS distance,
          sum(power(0.5, distance / ${SMOKE_HALF_DISTANCE_METRES})) AS weighted
        FROM (
          SELECT ST_Distance(projected_sensors.location, burning.geometry) AS distance
          FROM burning
        ) AS distances
      ) AS exposure
      WHERE exposure.distance IS NOT NULL
      ORDER BY projected_sensors.id
    `);
    return { sensors: result.rows };
  });
}
