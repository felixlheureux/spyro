# CONFIG — combustions and computed state

Describes combustion persistence and computed state, complementing the [static grid](FIRE-GRID-IMPORT.md) and [shared contracts](../packages/contracts/src/fires/README.md). [Ignition and prototype propagation](FIRE-IGNITION.md) use HTTP ingestion.

## Persistence

- Migration `0004_add_cell_combustions_and_states.sql`: apply with `pnpm db:migrate`.
- `cell_combustions` table: UUID `simulation_id`, `cell_id`, timestamptz `ignited_at`, bigint `burn_duration_ms`.
- Primary key `(simulation_id, cell_id)`: one combustion per cell per execution. Histories coexist without a `simulations` table.
- Foreign key to `simulation_cells`, with restricted deletion to preserve combustions.
- Strictly positive integer duration, at most `Number.MAX_SAFE_INTEGER`, consistent with the safe integers accepted by Zod/JavaScript.
- No stored status or end timestamp; no update task or trigger.
- `POST /api/fires/combustions` validates batches of 1–500 combustions for land cells in the current grid. A transaction preserves facts: identical retries are accepted with `processedCount: 0`; conflicting records return `409 CONFLICT` and roll back the batch. Timestamps retain PostgreSQL precision.

## State reads

Ordinary `fire_cell_states` view, defined in the Drizzle schema and created by migration:

- Joins combustions and static geometries; returns GeoJSON objects in EPSG:4326.
- Excludes future ignitions from results.
- Elapsed time below `burn_duration_ms`: `burning`; at the exact end and afterward: `burned`.
- Compares elapsed time and duration in SQL, without potentially overflowing timestamp addition for large durations.
- Uses a shared `CURRENT_TIMESTAMP`, fixed throughout the transaction. Reads modify no rows.

`findFireState(simulationId)` returns the `FireStateResponse` contract: identifier, `asOf` and filtered cells. A short transaction reads database time even when no cell is visible; `asOf` is a UTC string preserving PostgreSQL's six decimal places. Snapshots have no 500-cell limit.

## API

- `GET /api/fires/:simulationId/state` validates the UUID and directly returns the full snapshot produced by `findFireState`.
- A valid UUID without combustions returns an empty snapshot with its database-derived `asOf`.
- A malformed identifier returns the API's standard validation error.

## Frontend polling

The map requests the full snapshot every 1,000 ms during a simulation. This cadence is independent of runner ticks. After start confirmation, the parent passes the complete ACK to `showStartedFire`, which selects the fire and its ignition cell.

Current-fire discovery runs on page load, when picking starts (**Simulate fire**) and after commands. It polls every second during a pending start or a discovered `starting`/`active` fire, and every 5 s at rest so a fire started from another browser appears. The static grid is cached without periodic reads.

The simulation status pill calculates the affected-territory percentage from each successful snapshot: unique burning or burned cells divided by all cells in the static grid, including water cells. An empty or unavailable grid displays `N/A`.

When discovery confirms `idle`, the map refreshes the final snapshot. Snapshot polling continues while persisted cells are still `burning`, then stops when none remain. The displayed UUID and final snapshot remain available after completion.

Each fire GET allows at most three attempts (initial request plus two retries, one second apart). Exhausted retries stop that query's polling and preserve cached data; remount, window focus and reconnect do not restart it. Explicit refetch/invalidation can start a new consultation. Start/stop commands are never retried automatically. See [error display and manual recovery](FIRE-INITIAL-STATE.md#error-display-and-manual-recovery).

## Validation and next steps

Isolated PostGIS tests cover invalid references, duplicates, invalid durations, protection of referenced cells, multiple simulations, repeated generation preserving combustions, empty reads, exact ignition/end instants and snapshots exceeding 500 cells. Time boundaries are checked within a single transaction, without waiting or using JavaScript fake timers.

Tests generate small grids in a temporary database. They load no precalculated cell file and insert no fire data into the development database.

The CONFIG foundations include local grid generation, contracts, both tables, the view and internal reads. HTTP ignition, prototype propagation, ingestion, state reads and rendering are assembled. Review, QA and the GitLab pipeline validate integration before the final merge.
