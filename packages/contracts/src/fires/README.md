# Fire contracts — CONFIG

- `FireCell` describes a static GIS cell: `cellId`, non-negative integer `column` and `row`, GeoJSON Polygon and `isWater`.
- GeoJSON positions use `[longitude, latitude]`. Every ring is closed and has at least four positions. PostGIS checks spatial validity and cell dimensions.
- `cellId` is a non-blank string with surrounding whitespace removed. Preserve the persisted identifier, such as `mt-utm18-50m-osm-v1:1:0` (`gridId:column:row`). Consumers treat it as opaque and use explicit indices for neighbours; GPS coordinates remain separate data.
- `FireCombustion` links a cell to a runner-generated UUID `simulationId`. `ignitedAt` is an absolute UTC ISO timestamp ending in `Z`; `burnDurationMs` is a positive integer duration in milliseconds.
- These contracts describe two kinds of records, without requiring a separate simulations table. They do not calculate combustion states or generate identifiers.

## Grid loading and local generation

- `FireGridResponse` contains `cells` for one grid. Identifiers and `(column, row)` pairs are unique within that response; missing positions are allowed. There is no 500-cell read limit.
- `FireGridOutlineResponse` contains a WGS84 GeoJSON `MultiLineString` in `geometry`, or `null` when the current grid is empty. `GET /api/fires/grid/outline` returns only exterior rings, merging land and water cells in PostGIS before projection. Internal shared edges and hole boundaries are omitted; disconnected components keep separate rings. Ignition uses the same persisted grid cells.
- `pnpm db:seed:grid` builds cells locally in PostGIS from the monitored area and the dedicated OSM water fixture. The default size is 50 m; another size has its own grid ID. No precalculated grid JSON or external service is needed during generation.
- The origin is the projected bounding-box minimum rounded down to metres. Full squares are constructed in EPSG:32618 and exposed as EPSG:4326 GeoJSON; do not approximate metre offsets in longitude/latitude. The persisted `id` is mapped to `cellId`.
- Centres covered by the original monitored boundary define the minimum/maximum row and column; all positions within those index bounds are retained to form a complete metric rectangle. Existing cell geometries and identifiers remain unchanged.
- `ST_Covers` classifies water at each centre, including shorelines. Island holes stay terrestrial. This is centre coverage, not the water fraction over the square; source coverage must contain the original boundary and all retained centres.
- New OSM grids preserve older grid identifiers and combustion history. Water acquisition/normalization is manual; provenance, license and repairs are recorded in the dedicated fixture, without changing sensor-placement data.

## Commands and acknowledgements

- `FireStartRequest` contains the clicked `ignitionPoint` as a GeoJSON Point and accepts either a `weatherSelection` or a pre-resolved `weather` snapshot. The API resolves selected historical values when it handles the start request; if both weather fields are omitted, it defaults to regional historical weather. The API requires exactly one land cell from the current grid, including completed border positions. `FireIgnitionCommand` carries the resolved `cellId` and immutable weather snapshot to the runner, which enforces the single-active-fire rule.
- `FireStartResponse` contains `simulationId`, `ignitionCellId`, `ignitedAt` and the weather snapshot used. A successful acknowledgement follows runner acceptance and persistence of the first combustion. Schema validation alone does not prove that a fire started.
- `FireStopResponse` acknowledges the UUID targeted by `POST /api/fires/:simulationId/stop`. Success follows halted propagation and acknowledgement of already calculated combustion facts; it does not erase history or change stored burn durations.
- `FireCurrentResponse` describes the runner's current execution: `{ status: 'idle' }`, `{ status: 'starting' }` while initial persistence is pending, or `{ status: 'active', fire: FireStartResponse }` after confirmation. An unavailable runner is an HTTP error, never an idle response. This read does not change combustion facts or infer activity from history.
- `FireCombustionBatchRequest` contains `items`: 1–500 complete combustion records belonging to one simulation, with no repeated cell identifier. The initial limit follows the existing telemetry batch convention; the runner will split larger updates when ingestion is implemented.
- `FireCombustionBatchResponse` contains `simulationId`, `processedCount` and UTC `ingestedAt`. `POST /api/fires/combustions` counts newly inserted combustions, so an identical retry returns zero. Success follows storage or recognition of every item; conflicting records fail atomically rather than overwrite history.

The shared `GeoPointSchema` lives in `common/geo.ts` and remains re-exported from `sensors/sensor.ts` for compatibility. Schemas define messages; handlers and persistence remain in their owning apps.

## Fire weather selection and snapshot

- `FireWeatherSelection` independently selects `historical` or `custom` for temperature, humidity and wind. Wind speed and direction share one source.
- Custom values use °C (−50 to 60), percent (0 to 100), km/h (0 to 200) and degrees from 0 inclusive to 360 exclusive. Wind direction indicates where the wind comes from, measured clockwise from north.
- `FireWeatherSnapshot` contains the resolved non-null measurements, their UTC `observedAt` and each selection's source. Its measurements use the existing field names: `temperature`, `humidity`, `windSpeed` and `windDirection`.
- The snapshot schema validates shape and source-dependent custom ranges. The API resolves historical values, rejects unavailable values and rechecks historical measurements at `observedAt` before forwarding the snapshot. The runner retains the snapshot in memory for the active fire; past configurations are not persisted.

## State consultation

- `FireCellState` is `burning` or `burned`, as calculated by the SQL view using PostgreSQL real time. Contract validation does not recalculate these states.
- `FireStateCell` contains only `cellId`, GeoJSON `geometry` and `state`; indices and the static water classification stay in `FireCell`.
- `FireStateResponse` contains `simulationId`, UTC `asOf` and `cells`. `asOf` represents the common database time used for the response, including when `cells` is empty. The future API must supply it independently of rows when the SQL view returns none.
- Cell identifiers are unique within a response. Unlike write batches, full state responses have no 500-cell limit.
- The future API filters records by the requested simulation. The frontend maps the returned states to colors and polls independently of runner ticks, including when no new combustion is inserted.

## Fire exposure

- `FireExposureResponse` contains `sensors`: `sensorId`, `distanceMetres` to the nearest burning cell edge (0 inside one) and `weightedBurningCells`, each burning cell counting half as much every 75 m. It lists every sensor while a cell in the runner’s confirmed active simulation burns and is empty otherwise. It carries distances, not effects; the IoT worker owns the effect model.

See the [deterministic scenario](../../../../data/fixtures/fire-simulation/README.md) for sample cells, commands, batches and complete responses. The examples use fixed dates and synthetic geometry; they do not implement propagation, SQL state calculation or a historical replay endpoint.

Contract tests run in `apps/api/src/modules/fires/tests/` with the existing API unit-test project.
