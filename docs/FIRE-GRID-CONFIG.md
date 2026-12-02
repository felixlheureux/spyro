# Fire CONFIG — foundations and integration

Rules: [AGENTS.md](../AGENTS.md). Local data: [data/README.md](../data/README.md).

## Implemented foundations

- One PostgreSQL/PostGIS database and **two tables**: static GIS cells and combustions. No separate `simulations` table.
- `pnpm db:seed:grid` generates the grid locally from the monitored boundary and the dedicated fire OSM water polygons. This command performs no external data acquisition.
- Cells retain their identifier, grid, indices, Polygon and `isWater`. The default size is 50 m; storage uses EPSG:32618 and GeoJSON reads use EPSG:4326.
- Combustions contain a UUID `simulationId`, `cellId`, UTC `ignitedAt` and a positive integer `burnDurationMs`. A cell foreign key and a unique simulation/cell pair protect references.
- Zod contracts, synthetic examples, internal reads and the SQL view are integrated. See [grid generation](FIRE-GRID-IMPORT.md) and [combustions](FIRE-COMBUSTIONS.md).

Identifiers follow `mt-utm18-<size>m-osm-v1:column:row`. Older Sentinel cells and their combustions remain in the database: a new grid does not replace them. Combustion history is not a backup of the runner's execution state.

## Geography and water

The origin is the minimum of the projected boundary, rounded down to whole metres. Indices increase eastward and northward. Centres covered by the original geographic boundary determine the retained index bounds; every position inside those bounds is generated as a whole square. The current 50 m grid is a complete 93 × 89 rectangle (8,277 cells), also used as the ignition area and displayed outline.

`ST_Covers` classifies water at each centre, including shorelines. Islands remain land and overlapping polygons do not create duplicates. This does not measure the water fraction across the entire cell. Sensor water data remains unchanged.

The fixture documents OSM provenance, coverage, clipping and any repairs. Its coverage must contain the original boundary and every retained cell centre. The buffered fixture preserves the original polygons and adds their exterior continuations from the same local OSM extract. Accuracy depends on the source mapping and cell size; continuity is not guaranteed for every waterway.

## Time and displayed state

- Absolute UTC timestamps use `timestamptz`; fixed durations use milliseconds.
- The ordinary view joins cells and combustions without copying geometries or rewriting facts.
- A shared transaction-level `CURRENT_TIMESTAMP` determines `burning`, then `burned` at the exact end. Future ignitions are hidden.
- `findFireState(simulationId)` returns a filtered full snapshot with a database-derived `asOf`, even when the list is empty.

Stopping the runner process does not pause combustion aging. The [explicit stop command](FIRE-IGNITION.md) halts propagation while preserving stored combustion intervals.

## Runtime integration

```text
Loading: PostGIS → project API → runner grid in memory
Ignition: map → project API → runner
Propagation: runner → project API → new persisted combustions
Display: map → API polling → SQL view → geometries and states
```

The runner generates `simulationId` and keeps its calculation state in memory. Only one fire can be active. Calculation, persistence, polling and the IoT cadence remain independent.

[Ignition and prototype propagation](FIRE-IGNITION.md), runner acceptance and ingestion are implemented in #83. [Visualization](FIRE-INITIAL-STATE.md) uses full snapshots through HTTP polling, without SSE for fire. Simulated sensors react to burning cells through [fire exposure](ARCHITECTURE.md#fire-simulation-foundations); alerts continue to depend on telemetry, not fire ground truth.
