# Architecture

Read this before changing system boundaries. Keep this file to one page.

## Runtime

Grid loading, ignition commands, weather-aware propagation, combustion ingestion, the SQL state view and map polling are implemented. The Web ignition flow passes the confirmed start to the fire viewer; final manual QA and review validate the assembled flow.

Development startup runs migrations, then `pnpm db:prepare` once before application processes. It creates sensors/initial telemetry only when the sensor table is empty and reuses the idempotent current-grid generator. Existing sensor state, alerts, telemetry and combustion histories are preserved; a preparation failure stops startup.

```text
Historical weather → IoT worker → telemetry API → Postgres → detection/alerts
        └──────────→ Fire runner

Web notifications ← HTTP polling/API ← alerts

Map controls → API → Fire runner
Fire runner → API → PostGIS (new combustion records)
MapLibre ← HTTP polling/API ← SQL view (geometry and computed cell state)

Fire exposure: IoT worker → API → PostGIS distance to burning cells

Dialer → API (call history + voice token); browser audio ↔ Twilio
```

Self-hosted deployment (Docker Compose, Caddy, Cloudflare Tunnel, nightly reset): [deployment](DEPLOYMENT.md).

## Product model

One current monitored environment:

```text
historical hourly weather
+ active IoT fleet
+ GIS/terrain
+ optional active fire
```

Sensors and telemetry belong to this environment; each IoT device has its own sensor ID.

## Processes

```text
apps/
├── web/
├── api/
├── iot-worker/
└── fire-runner/
```

- **Web** — map, controls, panels, live visualization.
- **API** — contracts, persistence, telemetry/combustion ingestion, fire commands, snapshot queries, anomaly detection and alerts.
- **IoT worker** — many logical simulated sensors; produces normal telemetry.
- **Fire runner** — ignition, propagation, hidden fire truth, fire progression.
- **Postgres/PostGIS** — data, integrity, transactions, spatial queries and the approved read-only projection of combustion display state; no application workflows.

## Shared packages

- **`@spyro/contracts`** (`packages/contracts`) — Zod schemas and inferred types for client/server and cross-process contracts.
- **`@spyro/weather`** (`packages/weather`) — historical dataset, baseline validation, startup loading and weather interpolation shared by the API and IoT worker. Both processes use it locally; the worker does not fetch its baseline from the API.
- Sensor bias, measurement noise and batteries remain owned by the IoT worker; HTTP weather response contracts remain in `@spyro/contracts`.

## Real vs simulated

```text
real IoT → telemetry API → anomaly detection → alerts
```

```text
burning cells (SQL view) → sensor distances through API
simulated IoT → fire effect model → normal telemetry API
```

A simulated fire never modifies real IoT readings.

## Detection boundary

```text
fire truth ──→ visualization
    │
    └─→ simulated sensor effects
             ↓
          telemetry
             ↓
      anomaly detection
             ↓
           alerts
```

Alerts never read hidden fire state directly.

## Weather

MVP:

```text
one historical hourly dataset
→ regional baseline for 5×5 km
→ small deterministic variation per simulated sensor
```

Do not claim microclimates unless the input data supports them.

`@spyro/weather` owns the historical dataset, its validation and `interpolateWeather(baseline, instant)`. API and IoT worker each load and validate it once at startup. Both map Quebec local time (`America/Toronto`) to the repeated historical daily profile.

- **API** — `GET /api/weather/current` returns interpolated temperature, humidity, wind speed/direction and the UTC calculation timestamp, without sensor bias/noise. This is historical reference weather, not live observed weather. Measurements are nullable in `CurrentRegionalWeatherSchema` so a future dataset can report missing values.
- **Web** — `api.weather.current()` defines the query; the top-bar `WeatherChip` (details in its popover) refreshes it every 30 s because the value is interpolated continuously. Missing measurements show "Unavailable"; zero wind speed shows "Calm" instead of a direction.
- **IoT worker** — adds stable sensor bias and deterministic per-second noise; telemetry uses the real tick timestamp in UTC. Initial batteries remain worker-local and static; smoke is zero without a fire.

See [weather dataset](../packages/weather/data/README.md) and [worker datasets](../apps/iot-worker/data/README.md).

## Telemetry availability

- Environmental telemetry fields are required but nullable: `null` means unavailable; zero remains a valid measurement. Battery remains required and numeric.
- Partial readings are persisted and displayed independently. Disabled sensors keep reporting telemetry; their disabled state is stored separately (`disabledAt`) and excludes them from anomaly detection and alerts.
- This does not relax historical weather dataset validation: the baseline must remain complete.

## Alerts

Detection runs in the API on each `POST /api/telemetry/batch`, after the readings are stored. It reads telemetry only, never fire state. Decisions and tradeoffs: [ADR 0001](adr/0001-alert-detection-and-delivery.md).

```text
telemetry batch → insert → recent averages (SQL) → detectAnomalies (pure) → create, escalate or extend alerts
web AlertNotifier → GET /api/alerts every 1 s → notification → acknowledge
```

- **Rule** — each active sensor is compared with its own average over the 5 minutes before the batch (latest `observedAt` of the batch). A measurement needs at least 60 readings in the window to be judged. Wind and battery are not judged.
- **Levels** — gaps in physical units from the average: temperature rise +3 / +6 / +10 °C, humidity drop −10 / −15 / −20 points (`info` / `warning` / `critical`). Smoke (PM2.5, µg/m³) uses levels only: 35 / 55 / 150. Constants live in `modules/alerts/detection.ts`.
- **Corroboration** — a single signal stops at `warning`; `critical` needs at least two signals at `warning` or above on the same reading. A temperature above 45 °C is `critical` on its own, even without a reliable average, and corroborates the other signals. No absolute humidity threshold.
- **Model** — types `temperature_rise`, `humidity_drop`, `smoke_high`. A partial unique index allows one unresolved alert per sensor and type: a continuing anomaly extends `lastDetectedAt`; a higher severity escalates the same alert and makes it `active` again. Severity never decreases. Lifecycle: `active` → `acknowledged` → `resolved`; an active alert may be resolved directly.
- **API** — `GET /api/alerts` (active and acknowledged, most recently detected first), `POST /api/alerts/:id/acknowledge`, `POST /api/alerts/:id/resolve`, and for a listed selection (`alertIds`, 1–500, one statement each) `POST /api/alerts/acknowledge` and `POST /api/alerts/resolve`. Unknown alerts or alerts already past the change are ignored, so an alert detected after the action is never changed unseen.
- **Web** — `AlertNotifier` polls every second and notifies at most 3 new alerts at a time, most severe first (an escalation updates its notification), plus one summary of the others (**N more new alerts**; **View alerts** opens the Alerts tab, closing it acknowledges them in one request). A more severe new alert immediately takes the place of a less severe one, which returns to the summary without being acknowledged; at equal severity the shown cards stay, so a fire's stream of alerts does not rotate them. Closing or opening a card frees its place for the next alert. Notifications stay until closed, opened, seen elsewhere or resolved. **X** acknowledges; **View details** sets `selectedAlertId`, which opens the alert details; **Clear all**, on top of the stack while it is open (hover) with two notifications or more, closes and acknowledges them all. The cap keeps a fire's dozens of alerts readable and cheap to render (each notification re-measures the stack). On the map, an active sensor takes the color of its highest unresolved alert (yellow, orange, red); a disabled sensor stays grey.
- **Alert list** — the **Alerts** tab of the side panel (`AlertList`) shows the number of unresolved alerts (also in the browser tab title). It lists them grouped by sensor, most recently detected first or by severity, filters them by type and resolves them, one by one or all shown ones at once from the `⋯` menu after confirmation; sorting and filtering are done in the web (`sort-alerts.ts`) and remembered per browser. Clicking an alert sets `selectedAlertId`. Severity colors are shared with the map (`SEVERITY_BG_CLASSES`).
- **Alert details** — setting `selectedAlertId` (alert list, a sensor's open alerts or **View details**) switches the side panel to the **Alerts** tab and shows the alert's sensor details below the list, with the alert pinned at the top (`PinnedAlert`) and the history opened on its measurement with the reference average as a dashed line. It shows whether the alert was seen, acknowledges an active alert, can resolve it, and closes once it is resolved. A failed refresh keeps the last known details with a warning. The map highlights the alert's sensor with a ring of its severity color and centers on it.

## Phone calls

The operator calls any number from the app; calls are not linked to alerts.

```text
Dialer → POST /api/calls {number} → history row → short-lived voice token
Dialer → Twilio Voice SDK (WebRTC, microphone) → TwiML App → <Dial> number
```

- **API** (`modules/calls`) — validates the number with the shared `PhoneNumberSchema` (E.164 and a real number for its country, `libphonenumber-js`; the dialer enables **Call** with the same check), records every attempt in `calls` (`started` or `failed`, `calledAt`) and signs a 1 h Twilio access token locally (`twilio.ts`, the only Twilio-aware file; no Twilio request). `GET /api/calls` returns the 20 most recent calls. Without the four `TWILIO_*` variables the attempt is recorded as `failed` and the API answers `503 TELEPHONY_NOT_CONFIGURED`.
- **Web** (`features/calls`) — `phone.ts` is the only file that knows the Voice SDK, loaded on the first call. The dialer has **Call** and **History** tabs. Call shows one view per state: number entry, calling, in call (duration since the connection to Twilio, ringing included; optional tones keypad), ended or failed (not connected / call failed), with **Retry** / **Close**. History lists the recent calls; picking one fills the number. The end of a call is not recorded.
- Setup: [phone calls](LOCAL_DEVELOPMENT.md#phone-calls).

## Fire simulation foundations

- CONFIG targets two additional tables: static GIS cells and combustion records. The runner generates `simulationId` and keeps execution state in memory; historical combustions do not require a separate simulations table or provide automatic runner recovery.
- `pnpm db:seed:grid` generates cells locally from the monitored area and the fire-specific OSM water fixture, with no public-service call. Default resolution is 50 m; `--cell-size` selects another resolution. Origin is the projected bounding-box minimum rounded down to metres. Centre-covered cells define index bounds, filled into a complete rectangle (93 × 89 at 50 m); existing squares stay unchanged; `ST_Covers` classifies water with holes preserved. Storage remains EPSG:32618 and GeoJSON reads use EPSG:4326.
- Grid IDs are `mt-utm18-<size>m-osm-v1`; new grids preserve older cells and combustion history. Static reads contain `cellId`, `column`, `row`, GeoJSON Polygon and `isWater`, with no 500-cell limit. Water coverage must contain the monitored area; the sensor-placement fixture is unchanged.
- `GET /api/fires/grid/outline` exposes exterior rings of the current grid, including water, as WGS84 GeoJSON. The Web caches this static outline without polling; selection and server ignition checks use the same grid cells rather than the original GPS rectangle. Additive border completion preserves existing cells and histories; restart the runner after reseeding.
- At startup the runner loads `GET /api/fires/grid`, validates the shared contract and indexes cells in memory by ID and `(column, row)`. Network failures, timeouts and HTTP 5xx responses retry up to 10 attempts, 1 s apart, with a 5 s timeout per request. Empty/invalid grids and other HTTP errors fail immediately. Loading does not ignite a fire.
- The runner submits only new combustions through the API: `simulationId`, `cellId`, UTC `ignitedAt` and fixed positive `burnDurationMs`. The API owns persistence and retry handling.
- Ignition uses `GET /api/fires/grid` and `POST /api/fires`. The API resolves exactly one land cell in the current persisted grid using PostGIS, then commands the runner over HTTP. The runner reserves a single simulation synchronously and persists its first combustion through `POST /api/fires/combustions` before returning success. See [ignition integration](FIRE-IGNITION.md).
- The runner propagates among eight neighbours. The ignition delay depends on distance and the initial weather snapshot (temperature, relative humidity and directional wind). Land cells burn for 10 s. The source must still be burning when its neighbour ignites, and diagonals need a land cell beside the shared corner. Due ignitions retain their exact times on late ticks. See [propagation rules](FIRE-IGNITION.md#propagation).
- Pending combustion facts are bounded by the loaded grid, sent serially in batches of at most 500 and removed only after acknowledgement. Completion requires no burning cell, scheduled ignition or pending write. No durable recovery is added.
- A SQL view derives `burning`/`burned` using real PostgreSQL time without rewriting combustion rows. Consultation returns a full snapshot with database-derived `asOf`, including for an empty cell list.
- The frontend polls independently of runner ticks, even without new ignitions, and maps states to colors in MapLibre GeoJSON layers. US-12 handles last-known state and recovery after interruption. Fire does not use SSE; other domains retain their own requirements.
- A confirmed `FireStartResponse` selects the displayed simulation and ignition cell atomically through `showStartedFire`. Snapshot geometry supplies its outline; server states stay in TanStack Query. See [initial display](FIRE-INITIAL-STATE.md) for the handoff from US-11.
- `GET /api/fires/current` queries the runner over HTTP to rediscover its current fire after a browser reload or a refused duplicate start. It distinguishes idle, first persistence pending and confirmed active fire. The Web resumes snapshot polling using the confirmed UUID; idle/errors preserve the last displayed snapshot. No activity is inferred from historical combustion rows and runner restart recovery is unchanged.
- Fire discovery runs on page load, **Simulate fire** and commands, and polls every 5 s at rest so a fire started from another browser appears (one shared environment, several viewers). It polls every second during pending starts and `starting`/`active` fires. The runner still refuses a second fire (`409 CONFLICT`). On confirmed completion, snapshots refresh until persisted burning intervals have ended. Each fire GET has at most three attempts before automatic reads pause; focus, reconnect and remount do not bypass that limit. See [frontend polling](FIRE-COMBUSTIONS.md#frontend-polling).
- A UUID-scoped stop command freezes new propagation, drains already calculated combustion facts and releases the runner only after confirmation. It preserves immutable history and the real SQL display clock: already ignited cells still become `burned`. A retry of the last confirmed stop cannot affect a later fire; browser commands are not retried automatically. **End simulation** appears at the top centre of the map; its ACK preserves the displayed UUID, ignition outline and cells. Once discovery confirms idle, the UI reports zero active burning cells.
- After confirmed idle (explicit stop or natural completion), the bottom-left status pill keeps the ended results and offers **Clear**. Local `clearFire(simulationId)` removes only that UUID's display and pill, without stop/delete HTTP requests or changes to sensor/alert selection and histories. Unknown status retains the last display without offering **Clear**. A new confirmed start can replace it without a prior clear. See [display lifecycle](FIRE-INITIAL-STATE.md).
- **Fire exposure** — each worker tick reads `GET /api/fires/exposure`: for every sensor, PostGIS distance to the nearest `burning` cell edge (0 inside) and the burning cells weighted by distance (each halved every 75 m), scoped to the simulation reported active by the runner. Confirmed idle or starting yields no exposure, even while historical intervals are still aging. An unconfirmed runner status returns an HTTP error. The worker turns them into effects (`fire-effect.ts`), then applies bias, noise and sensor range. A failed read reports weather only for that tick.

  | Effect       | Model (demo constants)                                                   |
  | ------------ | ------------------------------------------------------------------------ |
  | Temperature  | +500 °C at the edge, halved every 5 m (exponential decay, CSIRO WF09021) |
  | Smoke PM2.5  | 500 µg/m³ per weighted burning cell: adds up, so it grows with the fire  |
  | Humidity     | Derived: constant water content while heated (Magnus formula)            |
  | Sensor range | Temperature ≤ 125 °C (SHT31), smoke ≤ 1000 µg/m³ (PMS5003)               |

  Smoke is the early signal: one burning cell reaches `warning` within ~240 m, a large front ~580 m. Heat (nearest cell only) and dryness confirm it within ~30 m, which makes the alerts `critical`. No wind drift, smoke travel time or sensor destruction.

The local generator, two tables, SQL state view, ignition, weather-aware propagation, combustion ingestion, HTTP grid/snapshot reads and map rendering are connected; see [grid generation](FIRE-GRID-IMPORT.md) and [combustions](FIRE-COMBUSTIONS.md). OSM acquisition remains manual. See [shared contracts](../packages/contracts/src/fires/README.md) and [synthetic examples](../data/fixtures/fire-simulation/README.md).

## Web interface

Full-height, map-first operator console; rules in [UI guidelines](UI-GUIDELINES.md).

- **Layout** — full-window map with a floating 40 px top bar (area, clock, weather chip, system status chip, **Call**, theme switch) and a floating, resizable left side panel. Map overlays, controls and camera padding follow the area the panels leave visible. The page never scrolls.
- **Side panel** — tabs **Alerts** / **Sensors** with counts. Each tab stacks a list over the selected item's details with a resizable divider. Sensor details (live readings, history chart with expand, open alerts, actions) are one component; an opened alert is pinned on its sensor's details in the Alerts tab with the chart on its measurement. Esc closes the details.
- **Map** — OpenStreetMap-based basemaps picked in the **Layers** panel: Topo (OpenTopoMap, default), Streets (OpenFreeMap Liberty, `VITE_MAP_STYLE_URL` overrides it), Satellite (Esri World Imagery); switching keeps the zone, fire and ignition overlays. It also toggles layers and counts sensors per marker colour. Markers are DOM elements with a read-only hover preview; selection never moves the map, only **Locate on map** and **Recentre** do (opening an alert still centres on its sensor, US-10).
- **Fire simulation** — **Simulate fire** → pick a cell → confirmation centred in the visible map area with editable, regionally initialized weather; a violet status pill and map frame while results are displayed. See [ignition](FIRE-IGNITION.md) and [initial state](FIRE-INITIAL-STATE.md).
- **Phone** — **Call** opens a floating, non-modal dialer (see [phone calls](#phone-calls)). It stays mounted while closed, so hiding it keeps the call going.
- **State** — server data in TanStack Query; session UI state (selection, hover, locate requests, displayed fire, dialer open) in `useAppStore`; per-browser preferences (theme, panel width and tab, list height, filters, sort, Layers panel open, layers, basemap, history period, dialer position) in `usePreferencesStore`, persisted in `localStorage`, validated with Zod and resettable from the system status popover.

## Backend

```text
apps/api/src/
├── modules/
│   └── <module>/
│       ├── api.ts
│       ├── schema.ts    # Drizzle tables
│       ├── database.ts
│       ├── service.ts   # only if needed
│       └── tests/
└── platform/
    ├── database/
    ├── logging/
    ├── health/      # /health and /ready
    ├── config/
    ├── errors/
    └── seed-data/   # deterministic sensor placement used by the seed
```

`modules/` = vertical domain slices. `platform/` = shared plumbing only.
