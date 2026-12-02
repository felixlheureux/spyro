import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  customType,
  integer,
  jsonb,
  pgTable,
  pgView,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import type { GeoPolygon } from '@spyro/contracts';

// Drizzle's built-in geometry column currently serializes points only.
const cellPolygon = customType<{ data: string }>({
  dataType: () => 'geometry(Polygon,32618)',
});

export const fireCells = pgTable(
  'simulation_cells',
  {
    id: text('id').primaryKey(),
    gridId: text('grid_id').notNull(),
    column: integer('column').notNull(),
    row: integer('row').notNull(),
    geometry: cellPolygon('geometry').notNull(),
    isWater: boolean('is_water').notNull(),
  },
  (table) => [
    unique('simulation_cells_grid_position_unique').on(table.gridId, table.column, table.row),
    check('simulation_cells_column_nonnegative', sql`${table.column} >= 0`),
    check('simulation_cells_row_nonnegative', sql`${table.row} >= 0`),
    check(
      'simulation_cells_geometry_valid',
      sql`ST_IsValid(${table.geometry}) AND NOT ST_IsEmpty(${table.geometry})`,
    ),
  ],
);

export const cellCombustions = pgTable(
  'cell_combustions',
  {
    simulationId: uuid('simulation_id').notNull(),
    cellId: text('cell_id')
      .notNull()
      .references(() => fireCells.id, { onDelete: 'restrict' }),
    ignitedAt: timestamp('ignited_at', { withTimezone: true }).notNull(),
    burnDurationMs: bigint('burn_duration_ms', { mode: 'number' }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.simulationId, table.cellId] }),
    check('cell_combustions_duration_positive', sql`${table.burnDurationMs} > 0`),
    check(
      'cell_combustions_duration_safe_integer',
      sql`${table.burnDurationMs} <= 9007199254740991`,
    ),
  ],
);

export const fireCellStates = pgView('fire_cell_states', {
  simulationId: uuid('simulation_id'),
  cellId: text('cell_id'),
  geometry: jsonb('geometry').$type<GeoPolygon>(),
  state: text('state', { enum: ['burning', 'burned'] }),
  asOf: timestamp('as_of', { withTimezone: true }),
}).as(sql`
  SELECT ${cellCombustions.simulationId} AS simulation_id,
    ${cellCombustions.cellId} AS cell_id,
    ST_AsGeoJSON(ST_ForcePolygonCCW(ST_Transform(${fireCells.geometry}, 4326)), 9, 0)::jsonb AS geometry,
    CASE
      WHEN EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - ${cellCombustions.ignitedAt})) * 1000
        < ${cellCombustions.burnDurationMs} THEN 'burning'
      ELSE 'burned'
    END AS state,
    CURRENT_TIMESTAMP AS as_of
  FROM ${cellCombustions}
  JOIN ${fireCells} ON ${fireCells.id} = ${cellCombustions.cellId}
  WHERE ${cellCombustions.ignitedAt} <= CURRENT_TIMESTAMP
`);
