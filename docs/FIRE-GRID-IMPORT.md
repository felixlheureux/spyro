# Static grid — local PostGIS generation

Complements the [CONFIG foundations](FIRE-GRID-CONFIG.md). Covers local generation and grid/outline reads; combustions and the state view are described [separately](FIRE-COMBUSTIONS.md).

## Usage

`pnpm dev` runs `pnpm db:prepare` once after migrations, which calls this generator for the current grid before services start. Existing data is preserved; conflicts stop startup. The commands below remain available for manual generation.

```bash
pnpm db:migrate
pnpm db:seed:grid

# Alternative resolution, in a separate grid
pnpm db:seed:grid --cell-size 25
```

`loadFireGridConfiguration(cellSizeMetres = 50)` reads the [boundary](../data/fixtures/monitored-area.json) and [dedicated fire water polygons](../data/fixtures/fire-simulation/water-areas.json). The seed then calls `generateFireGrid`, without network access or precalculated cell JSON. Sensor-placement fixtures remain unchanged.

## Generation and identity

- Default size: 50 m. The derived identifier is `mt-utm18-<size>m-osm-v1`; each cell appends `:column:row`.
- Origin: minimum of the boundary projected into EPSG:32618, rounded down to whole metres. Indices start at zero and increase eastward and northward.
- Centre-covered cells define the minimum/maximum retained row and column. `generate_series` and `ST_MakeEnvelope` fill every position within those bounds, producing a complete metric rectangle without moving or clipping existing squares.
- `ST_Covers` determines water at the centre, including shorelines. Holes remain land and overlaps do not duplicate cells.
- Zod validates inputs; PostGIS checks topology and requires water coverage for the original boundary and every retained cell centre, including completed border positions.
- Generation is transactional and serialized by `gridId`. An identical run inserts no cells. Conflicting geometry or water classification, or removal of existing cells, causes a rollback. An extension may add cells if existing cells remain identical.

Changing a grid's meaning requires a new version. The OSM prefix distinguishes this generation from the older Sentinel grid; existing cells, combustions, sensor data and telemetry are preserved.

The November 26 border completion is additive: the current 50 m grid keeps its origin and identity, adding 7 cells in column 0 (rows 0–6) and 14 in row 0 (columns 79–92). It contains 8,277 cells (93 × 89). Re-running `pnpm db:seed:grid` inserts only missing cells. Restart the runner after updating an existing development database, since its grid is loaded at startup.

## Persistence and reads

- `simulation_cells`: `id`, `grid_id`, `column`, `row`, `geometry`, `is_water`.
- Stable primary IDs, a unique position per grid, non-negative indices and valid, non-empty Polygons in EPSG:32618.
- `findFireGridCells(gridId)` returns one grid: `cellId`, indices, an EPSG:4326 GeoJSON Polygon object with a counterclockwise exterior ring, and `isWater`.
- Responses conform to `FireGridResponseSchema`; missing positions are allowed, without a 500-cell read limit.
- Module `apps/api/src/modules/fires/`: `grid.ts`, `database.ts`, `schema.ts`, `tests/`. Existing migrations remain tracked; no database reset is required.

`GET /api/fires/grid` exposes the current grid. The runner loads it at startup, validates `FireGridResponseSchema` and keeps two in-memory indexes: identifier and `(column, row)`. Missing positions remain missing; grid loading does not define neighbour rules.

`GET /api/fires/grid/outline` returns exterior rings as WGS84 GeoJSON `MultiLineString`, or `geometry: null` for an absent grid. PostGIS merges all current-grid cells, including water, before extracting their exterior rings. The Web caches this static outline without polling and preserves it across basemap changes. Ignition uses the same persisted grid cells, not the old GPS rectangle.

## Data and verification

The OSM fixture is acquired manually, then normalized and clipped locally while preserving islands. Provenance, coverage, ODbL licensing and repairs are recorded in its metadata. The refresh procedure is in [data/README.md](../data/README.md).

PostGIS tests use small deterministic geometries: dimensions/SRID, centres on boundaries, water/holes/overlaps, constraints, repeated runs, rollback and history preservation. Checks of the actual fixture verify its shape and coverage without calling a public provider. Validation commands follow [AGENTS.md](../AGENTS.md).

Manual verification on November 11, 2026, in a temporary Testcontainers database:

- Before border completion: 50 m, 8,256 cells, including 644 classified as water; approximately 2 s for the command, then zero insertions on the second run.
- 10 m: 205,764 cells; approximately 18 s for the command. This resolution verifies functionality; it does not change the 50 m default.

These timings are local measurements without network acquisition. Older Sentinel cells remain preserved if they already exist in the database.
