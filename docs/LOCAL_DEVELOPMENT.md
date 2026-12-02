# Local Development

Use one command to run the full development stack:

```bash
pnpm dev
```

It executes `scripts/dev.mjs` which coordinates startup order:

```text
start PostGIS in Docker
→ wait for DB health (pg_isready)
→ run migrations (pnpm db:migrate)
→ prepare missing data (pnpm db:prepare)
→ start API (Express 5, port 8080)
→ start frontend (Vite React, port 3000)
→ start IoT worker (simulated sensors batch)
→ start fire runner (fire progression engine)
```

All application logs appear in the same terminal with clear, color-coded prefixes:

```text
[API]   POST /api/telemetry/batch 204 24ms
[IOT]   batch sent sensors=200
[FIRE]  tick=481 burning=37 changed=8
[WEB]   Vite ready
```

Database queries are not logged by default to keep the terminal readable.

For a normal restart, stop the stack with `Ctrl+C`, then run `pnpm dev` again. PostGIS stays running and existing database data is preserved.

The API, IoT worker and fire runner exclude the monorepo root's `node_modules` from `tsx watch`. Application and shared workspace source edits still reload the affected services. Stop the stack before installing dependencies, then restart after installation completes.

A fire runner restart loses its in-memory simulation; persisted combustion history remains available. Unexpected reloads can therefore interrupt propagation and briefly make the Web report an unavailable fire status.

---

## Viewing & Filtering Logs

When `pnpm dev` is running, full logs for each subsystem are continuously written to `logs/<service>.log` (which are gitignored).

### View from another terminal session

To tail logs in real time from a separate terminal without launching duplicate processes:

```bash
pnpm logs:api      # Live tail API logs (logs/api.log)
pnpm logs:web      # Live tail Vite frontend logs (logs/web.log)
pnpm logs:iot      # Live tail IoT worker logs (logs/iot.log, alias: logs:worker)
pnpm logs:fire     # Live tail Fire runner logs (logs/fire.log)
pnpm logs:all      # Live tail all services combined with colored prefixes (alias: pnpm logs)
pnpm db:logs       # Tail PostgreSQL database Docker logs
```

### Filter logs at startup in `pnpm dev`

All subsystems still execute in the background, but you can control which logs print to stdout:

```bash
pnpm dev --api              # Only display API logs
pnpm dev --show api,fire    # Display API and Fire runner logs
pnpm dev --mute iot         # Mute noisy IoT worker logs (alias: pnpm dev --no-iot)
```

### Interactive runtime toggles

While `pnpm dev` is running in your terminal, use single keypresses to toggle streams on the fly:

- `1`: Toggle API logs ON / MUTED
- `2`: Toggle WEB logs ON / MUTED
- `3`: Toggle IOT logs ON / MUTED
- `4`: Toggle FIRE logs ON / MUTED
- `a`: Enable all log streams
- `m`: Mute all log streams
- `c`: Clear terminal screen
- `?`: Show shortcut help
- `q` / `Ctrl+C`: Gracefully stop all services

---

## Focused Subsystem Commands

For isolated debugging when you only want to start a single process without the rest of the stack:

```bash
pnpm dev:web       # Only Vite frontend
pnpm dev:api       # Only Express API
pnpm dev:iot       # Only simulated IoT worker (alias: dev:worker)
pnpm dev:fire      # Only fire runner
```

---

## Fire Ignition Preview

`pnpm dev` prepares the current **50 m grid** once before starting services. It reuses the existing generator: identical cells stay intact, missing cells are added and contradictory existing cells cause an error. No separate seed command is required for a normal startup. To run grid generation manually after migrations:

```bash
pnpm db:seed:grid
```

This generates the current grid without deleting existing data. Click **Simulate fire** at the bottom of the map, then click a land cell and confirm the ignition.

If picking shows **No simulation cells are available**, inspect startup preparation errors and restart `pnpm dev`; no database reset is needed. See [fire ignition integration](FIRE-IGNITION.md) for the preview and backend responsibilities.

The fire runner loads the grid through the API before ticking. During `pnpm dev`, it tolerates the API starting later: network failures, timeouts and HTTP 5xx responses retry up to 10 attempts, 1 s apart, with a 5 s timeout per request. Retries log `API not ready; retrying fire grid load in 1 s`. Empty/invalid grids and other HTTP errors fail immediately; generate a missing grid with `pnpm db:seed:grid` and restart `pnpm dev`. A successful startup logs `Fire grid loaded; runner ready` and the cell count; no fire ignites automatically. Run its tests with `pnpm test:fire` (also included in `pnpm test` and `pnpm check:fast`).

`Start fire` persists the initial land-cell ignition before confirming. The runner spreads to eligible neighbours using the weather confirmed at ignition. Each cell burns for 10 s. See the [propagation rules](FIRE-IGNITION.md#propagation). The API reaches the runner using `FIRE_RUNNER_BASE_URL` (default `http://localhost:8081`); the runner listens on loopback using `FIRE_RUNNER_PORT` (default `8081`). Set both consistently when changing ports; root `.env.example` lists them. Failed combustion batches are retained and retried; do not interpret an unconfirmed browser response as proof that nothing started.

---

## Sensor Telemetry History

Select a sensor on the map or in the **Sensors** tab: its details show the history chart directly. Choose **1 h**, **6 h**, **12 h** or **24 h** (remembered) and a measurement tab; **Expand chart** opens it large. The information button shows observation counts, available dates and history limitations.

- Latest telemetry and history refresh every second while a sensor's details are displayed; closing the details stops these requests.
- Requests return at most **1,000 points**. The API averages readings into fixed time buckets (period ÷ `maxPoints`, aligned to UTC), so past points stay stable between refreshes and only the newest bucket changes. Wind direction uses a circular mean.
- Missing values (`null`) are excluded from bucket averages and wind-direction frequencies. Zero remains a valid measurement. A measurement tab without available values displays a message.
- The wind rose shows direction frequencies among returned points with non-zero wind speed.
- Gaps longer than **5 minutes between returned points** interrupt the curves. Available observations may cover only part of the requested period.
- Empty histories, measurements within a single point and loading errors are reported. Switching period keeps the previous chart until the new one loads. Use **Retry** after a failed request.
- Smoke represents PM2.5 concentration in **µg/m³**.

API: `GET /api/sensors/:id/telemetry/history?hours=1&maxPoints=1000`.

Parameters: `hours` accepts 1–24 (default: 1); `maxPoints` accepts 1–1,000 (default: 1,000).

---

## Alerts

The API checks each telemetry batch for anomalies; the web shows a notification at the bottom right for each new or escalated active alert. Rules and decisions: [Architecture — Alerts](ARCHITECTURE.md#alerts).

- Notifications are colored by severity (yellow `info`, orange `warning`, red `critical`) and stay until closed. **X** marks the alert as seen; **View details** opens it in the **Alerts** tab of the side panel, pinned on its sensor's details where it can be resolved, and highlights its sensor on the map.
- A seen alert stays in `GET /api/alerts` without notifying again, unless its severity rises.
- The **Alerts** tab of the side panel shows the number of unresolved alerts (also in the browser tab title). It groups them by sensor, sorts them (Recent, Severity), filters them by type and resolves them with **Resolve**. Clicking an alert opens the same details.
- The simulated worker sends normal readings and zero smoke, so it normally does not raise an alert on its own.

Generate test alerts with `pnpm dev` running for at least 1 minute (relative alerts need 60 readings in the 5-minute average):

```bash
pnpm demo:alerts          # each signal at info/warning, corroborated critical, 45 °C, escalation, repeat, resolution
pnpm demo:alerts reset    # resolve every open alert
```

The script sends anomalous readings to `POST /api/telemetry/batch`, like a sensor would, so it exercises the real detection. These readings are stored as telemetry: they appear in the sensor history and count in its average for 5 minutes.

---

## Phone calls

The top-bar **Call** button opens the dialer. Without the `TWILIO_*` variables, the call is recorded as failed and the dialer shows **Phone (VoIP) service not connected**. To make real calls (Twilio console):

1. Get a Twilio phone number (the caller ID). A trial account only calls verified numbers and plays a trial message first.
2. Create a TwiML Bin: `<Response><Dial callerId="+1YOUR_TWILIO_NUMBER">{{To}}</Dial></Response>`.
3. Create a TwiML App whose Voice Request URL is that bin's URL → `TWILIO_TWIML_APP_SID` (`AP…`).
4. Create a Standard API key → `TWILIO_API_KEY_SID` (`SK…`) and `TWILIO_API_KEY_SECRET`; plus `TWILIO_ACCOUNT_SID` (`AC…`).
5. Fill them in `.env` and restart `pnpm dev`. The browser asks for the microphone on the first call.

Check Voice geographic permissions if a number is refused. Tests never call Twilio.

## Database Management, Migrations & Seeded Data

See the dedicated [**Database & Migrations Guide (`docs/DATABASE.md`)**](DATABASE.md) for full schema modification workflows, PostGIS rules, and best practices.

### Common Commands

```bash
pnpm setup         # Initial boot + migrate + seed
pnpm db:generate   # Generate a new SQL migration from TypeScript schema changes
pnpm db:migrate    # Apply pending Drizzle migrations against PostGIS
pnpm db:seed       # Seed deterministic sensor fleet (100 sensors) and baseline telemetry
pnpm db:prepare    # Prepare missing sensors and current fire grid; preserve existing data
pnpm db:seed:grid  # Generate the current 50 m fire grid without deleting existing data
pnpm db:studio     # Launch Drizzle Studio browser interface
pnpm db:reset      # Reset volume, re-migrate, and re-seed
pnpm db:nuke       # Hard nuke: deletes container + volume, boots fresh PostGIS, migrates, and seeds
pnpm db:shell      # Open psql interactive shell
pnpm infra:down    # Stop Docker containers (preserves data)
pnpm infra:nuke    # Strip all containers and volumes (--remove-orphans)
```

### Seeded Data for Development

`pnpm dev` calls `pnpm db:prepare` once after migrations. Sensors and their initial readings are created atomically only if the sensor table is empty. Any existing fleet, including a partial one, is preserved along with telemetry, alerts and disabled states. Grid preparation preserves current/legacy cells and combustion history. A failure stops startup before services launch.

When you run `pnpm setup` or `pnpm db:seed`:

- **100 active sensors** are deterministically generated across the 5×5 km Mont-Tremblant zone (`SN-TREMBLANT-001` through `SN-TREMBLANT-100`) using PRNG seed `42`. The seed leaves `disabled_at` unset (`NULL`).
- **Baseline telemetry** is inserted for every sensor (temperature ~22 °C, humidity ~45%, wind ~15 km/h, normal battery, clean smoke reading).
- In development (`pnpm dev`), the **IoT worker** (`apps/iot-worker`) discovers the sensors and streams live telemetry batches to the API. Disabled sensors may still report telemetry; their disabled state is represented separately.

### Migration Workflow Summary

1. Modify or add table schemas in `apps/api/src/modules/<module>/schema.ts`.
2. Generate migration: `pnpm db:generate` (creates SQL in `apps/api/drizzle/`).
3. Inspect and verify generated SQL.
4. Apply migration: `pnpm db:migrate`.
5. Run integration tests: `pnpm test:integration` (Testcontainers verifies migrations against real PostGIS).

---

## Coverage Gate

Coverage is a **hard CI gate** enforced via Vitest and Lefthook.

### Requirement

Minimum global coverage:

```text
lines       70%
statements  70%
functions   70%
branches    70%
```

Run locally:

```bash
pnpm test:coverage
```

The command exits non-zero if any threshold falls below 70%.

### What counts

Application source included:

```text
apps/api/src/**/*.ts
apps/web/src/**/*.{ts,tsx}
apps/iot-worker/src/**/*.ts
apps/fire-runner/src/**/*.ts
packages/contracts/src/**/*.ts
```

Excluded non-application code:

```text
tests/**
**/*.test.*
**/*.spec.*
**/*.d.ts
generated code
migrations
apps/api/src/server.ts
apps/web/src/main.tsx
apps/web/src/components/ui/**
```

### Git Hooks & CI

- **Git Hook:** `lefthook` runs `pnpm test:coverage` automatically on `pre-push`.
- **CI:** The CI pipeline runs `pnpm test:coverage` in the `test` stage. If coverage falls below 70%, the pipeline fails.
