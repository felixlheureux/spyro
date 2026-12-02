# US-11 — interface and start command

Contracts: [CONFIG](../packages/contracts/src/fires/README.md). The ignition UI comes from #77 (redesigned in #98); #83 connects ignition and prototype propagation.

| Method and route                     | Contract                                                     | Purpose                                                         |
| ------------------------------------ | ------------------------------------------------------------ | --------------------------------------------------------------- |
| `GET /api/fires/grid`                | `FireGridResponse`                                           | Current grid used by the runner, with geometries and `isWater`. |
| `POST /api/fires`                    | `FireStartRequest` → `FireStartResponse`                     | Start a fire at the selected GPS point.                         |
| `POST /api/fires/combustions`        | `FireCombustionBatchRequest` → `FireCombustionBatchResponse` | Persist combustions submitted by the runner.                    |
| `GET /api/fires/:simulationId/state` | `FireStateResponse`                                          | Full snapshot used by the map and its polling.                  |
| `GET /api/fires/current`             | `FireCurrentResponse`                                        | Find the runner's current fire or pending initial persistence.  |
| `POST /api/fires/:simulationId/stop` | `FireStopResponse`                                           | Stop the targeted fire after acknowledgement of pending writes. |

## Ignition

- Body: `{ ignitionPoint, weatherSelection? }`. The UI sends the values shown by the sliders as custom inputs. A pre-resolved `weather` snapshot remains accepted for direct callers.
- The server resolves exactly one cell in the current grid, validates its water classification, and enforces a single active fire.
- The grid being queried must be the one used for ignition; do not combine older grids retained for history.
- Response `201` follows runner acceptance and persistence of the first combustion: `simulationId`, `ignitionCellId`, UTC `ignitedAt`, and the weather snapshot used.
- The runner keeps a copy of that snapshot in its in-memory active-fire state and returns it from both the start response and `GET /api/fires/current`. No past weather configurations are persisted.
- `GET /api/fires/grid` reads only the current `mt-utm18-50m-osm-v1` grid. It returns `200`, including for an empty list; picking then reports that no cells are available.

`resolveFireIgnition(input)` validates the command and returns the unique land `cellId`. PostGIS transforms the clicked WGS84 point into EPSG:32618 and checks the current grid cells using `ST_Covers`. These full cells define the ignition area, including completed border cells beyond the original GPS rectangle. A shared cell edge is rejected even if only one cell is land; no nearest-cell fallback is used. An empty grid or a point without a cell returns `422 INVALID_IGNITION_LOCATION`.

## Weather selection

The Web uses `GET /api/weather/current` to initialize the temperature, humidity, wind speed and direction sliders when the confirmation opens. Temperature, humidity and speed start at the nearest tenth within their slider bounds. Direction starts at the nearest whole degree. Missing individual measurements use labelled defaults. If the regional query fails before values are available, the operator can retry or cancel.

On `POST /api/fires`, the Web sends the displayed values as custom inputs. The API validates them and sends the resulting immutable `FireWeatherSnapshot` to the runner. Direct API callers may still choose historical sources, which the API resolves at request time. An unavailable historical measurement returns `422 FIRE_WEATHER_UNAVAILABLE`. Custom ranges are −50 to 60 °C, 0 to 100% humidity, 0 to 200 km/h wind speed, and 0° to less than 360° wind direction (clockwise from north).

The API sends `{ cellId, weather }` (`FireIgnitionCommand`) to the runner's internal `POST /fires`, bound to `127.0.0.1:8081` by default. The runner generates the UUID, reserves the simulation before any `await` and uses a fixed combustion duration of **10 s per land cell**. It persists the first combustion through the API before returning `201`. Loading does not start a fire.

Ingestion is transactional: identical retries are accepted without a new insertion; conflicting records are rejected without changing history. The runner submits at most 500 combustions per request, with one request in flight; after a failure, only unacknowledged data is resent. Pending data is bounded by the grid, since each cell burns only once per simulation. Browser commands are not retried automatically; a `503` does not prove the absence of a fire. Stopping the process does not pause SQL state aging, and restarting does not recover the simulation.

## Propagation

The runner treats land cells as uniform fuel. Each burning cell can reach its eight neighbours. Water, missing cells and cells that have already ignited are excluded. A diagonal also requires at least one land cell along the two cardinal sides of its shared corner.

The base delay is 4 s across a shared edge and approximately 5.7 s along a diagonal at 20 °C, 50% relative humidity and calm wind. The runner uses the immutable weather snapshot from ignition and divides the distance-based delay by the product of three rate factors:

- **Temperature** increases the rate above 20 °C and reduces it below 20 °C. The factor varies linearly and levels off at ±15% for differences of 40 °C or more.
- **Relative humidity** slows the rate above 50% and increases it below 50%. Its factor varies linearly from +15% at 0% to −15% at 100%.
- **Wind** uses the projection of the downwind direction onto the step toward the neighbour. The wind speed scales this effect linearly up to 200 km/h, where the rate factor varies by up to ±65%. A calm wind or a perpendicular step leaves the rate unchanged. A wind from 270° favours propagation to the east.

These coefficients tune a demonstration with uniform fuel. They are defined in `apps/fire-runner/src/propagation.ts`.

The runner rounds the delay to milliseconds and only schedules a neighbour if the source is still burning at the scheduled instant. Several sources can offer ignition times for the same cell, and the earliest eligible time wins. Waves retain their scheduled times even after a late tick. Propagation begins after the first combustion is acknowledged. The simulation ends after the last burn, scheduled ignition and unacknowledged write are gone.

Configuration: API `FIRE_RUNNER_BASE_URL`; runner `FIRE_RUNNER_PORT`. Bounded requests: API → runner 8 s, runner → API 5 s; the request identifier is forwarded. Tests cover the deterministic engine, runner HTTP and flows using an actual runner process with temporary PostGIS.

Errors use the existing `ApiErrorResponse` format:

| HTTP  | Code                        | Case                                                                      |
| ----- | --------------------------- | ------------------------------------------------------------------------- |
| `400` | `VALIDATION_ERROR`          | Invalid body or GPS coordinates.                                          |
| `422` | `FIRE_WEATHER_UNAVAILABLE`  | A selected historical weather measurement is missing; use a custom value. |
| `422` | `INVALID_IGNITION_LOCATION` | Point with no unique land cell in the current grid.                       |
| `409` | `CONFLICT`                  | A fire is already active.                                                 |
| `503` | `INTERNAL_ERROR`            | Runner temporarily unavailable.                                           |
| `500` | `INTERNAL_ERROR`            | Unexpected error.                                                         |

## Stopping

`POST /api/fires/:simulationId/stop` forwards the same command to the runner (`POST /fires/:simulationId/stop`). Response `200` contains the stopped UUID. Invalid identifiers are rejected; an unknown fire returns `404`, and an unconfirmed stop returns `503`.

The request immediately freezes propagation and reserves the runner while already calculated writes are acknowledged. A persistence failure retains this request for recovery. Retrying the last confirmed stop is recognized without affecting a possible new fire. No historical combustion is deleted or modified.

## Frontend and integration

- **Simulate fire** at the bottom left of the visible map (centred while previous results are displayed) goes straight into picking mode (enabled only when discovery reports an idle runner). A bar at the top centre says "Click a land cell to ignite · Esc to cancel" and carries the grid status (accessible loading status, load error or empty grid with **Retry grid loading**), location errors, display errors with **Retry map display**, and **Cancel selection**. Esc also cancels. Nothing moves or zooms the map: the monitored area is framed once on load, and **Recentre** frames it again.
- Picking shows the grid and suspends marker interactions without clearing the selected sensor. A click keeps the exact GPS coordinates for the command and marks the cell in violet with a dot at the **cell centre**; this preview is not a started fire.
- A valid click opens a scrollable confirmation centred within the visible map. It shows the ignition coordinates and editable weather sliders, including a keyboard-accessible wind direction dial. Regional refreshes leave the open draft intact.
- Picking stays on. Clicking another valid cell updates the displayed coordinates and clears a previous location error while preserving the open draft. Expanding the active simulation status shows the values used.
- While initialization or a fire is in progress, **Simulate fire** is hidden and the status pill shows the current status. **End simulation** is available at the top centre of the map; its confirmed stop retains the displayed results. After confirmed idle, the pill offers local **Clear** and **Simulate fire** returns. A new start needs no prior clear and replaces the old display only after confirmation; see [ending and clearing](FIRE-INITIAL-STATE.md).
- Selection queries the rendered grid cells through MapLibre (`queryRenderedFeatures`), without geographic calculations or a second GPS boundary in the Web app. Points without a cell, ambiguous or in water are rejected; the server remains responsible for final validation.
- Cancelling sends no command. During submission, the confirmation stays open with its loading state and locked actions. Failures keep the confirmation open with their message; a `409` closes it and shows the conflict under the pill while discovery reveals the existing fire. Grid or rendering errors offer a retry.
- `api.fires.grid()` exposes Query `['fires', 'grid']`; `api.fires.start()` exposes mutation `['fires', 'start']`. `api.weather.current()` supplies the regional reference.
- The client validates contracts. No optimistic start or automatic POST retry: a lost or invalid response means an unconfirmed outcome, because the fire may have actually started.
- `SensorMap` exposes `onFireStarted(response: FireStartResponse)`, called only after a valid API confirmation. That successful start closes the confirmation and ends picking mode.
- A confirmed local start brings the status pill in with a brief transform/opacity animation. Polling and discovery do not replay it; reduced-motion preferences skip it.
- The parent passes the complete ACK to `showStartedFire` through `SensorMap.onFireStarted`. The snapshot Query runs for this fire and highlights the ignition cell using its returned geometry.
- After a reload or a rejected start with `409`, the current-fire lookup retrieves the same metadata from the runner; the status pill indicates an active or initializing simulation. See [display recovery](FIRE-INITIAL-STATE.md).
- Web tests use MSW and simulate the MapLibre boundary; backend tests exercise actual ignition and persistence with temporary PostGIS. Polling retains its independent 1 s interval and last-known state during a network error.
