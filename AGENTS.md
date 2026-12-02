# spyro Monitoring Platform — Engineering Rules

These rules apply when modifying or adding code to the spyro Monitoring Platform.

The goal is to build a clean, maintainable product **incrementally**, with strong tests and clear boundaries, without premature infrastructure or research-grade complexity.

This file is intentionally comprehensive. Other docs should stay short and link here instead of duplicating these rules.

## Required context before implementation

Before designing or implementing anything:

1. read this file;
2. read `docs/ARCHITECTURE.md`;
3. for any web UI change, read `docs/UI-GUIDELINES.md`;
4. inspect nearby code before introducing a new pattern.

Existing architectural decisions are **constraints, not suggestions**. Do not silently replace them.

When a durable architecture decision changes:

- update `docs/ARCHITECTURE.md`;
- update this file if an engineering rule changed;
- add a short ADR only if the rationale is likely to be questioned later.

---

# 1. Work incrementally

Do not make large implementations unless explicitly requested.

Prefer:

```text
understand
→ inspect existing patterns
→ implement a small complete step
→ test
→ review
→ continue
```

For larger features, break work into small vertical slices that can be understood and reviewed independently.

Do not implement future steps automatically because they seem obvious.

Keep changes focused on the current request.

Avoid unrelated refactors.

---

# 2. Build vertical slices

Prefer complete behavior through the system rather than building large horizontal layers in advance.

```text
shared contract
→ API
→ validation
→ service/domain behavior
→ database
→ backend flow test
→ frontend API/query
→ UI
→ frontend test
```

Each slice should leave the application working.

The canonical reference slice is the **Live Simulated Sensor Fleet**.

---

# 3. Backend organization: modules and platform

The backend has two main organizational concepts:

```text
apps/api/src/
├── modules/
└── platform/
```

## `modules/`

A module is a vertical domain/product slice.

Examples:

```text
modules/
├── sensors/
├── telemetry/
├── alerts/
├── simulations/
└── fires/
```

Default module shape:

```text
module/
├── api.ts
├── schema.ts
├── database.ts
├── service.ts   # only if needed
└── tests/
```

Responsibilities:

- `api.ts` — Express routes, request validation, response serialization;
- `schema.ts` — Drizzle table definitions (no queries, so it can be imported without opening a connection);
- `database.ts` — module-specific queries and persistence;
- `service.ts` — business/domain logic only when actually needed;
- `tests/` — tests for that module.

Do not create controller/repository/mapper/factory layers by default.

Split files only when a real size or responsibility problem appears.

## `platform/`

`platform/` contains shared application plumbing.

Examples:

```text
platform/
├── database/
├── logging/
├── health/
├── readiness/
├── config/
└── errors/
```

Do not put domain behavior in `platform/`.

---

# 4. Keep reusable concerns separate

Do not duplicate database clients, loggers, environment parsing, global error handling, or shared HTTP/app setup.

However, do not extract code merely because it _might_ become reusable someday.

Prefer duplicating a tiny obvious thing temporarily over creating a complicated abstraction for hypothetical reuse.

---

# 5. Domain language over implementation language

Names should describe what the product does, not which library currently powers it.

Prefer:

```ts
getSensors();
createIgnition();
detectAnomalies();
generateTelemetry();
```

over implementation-flavored names.

Implementation-specific names are fine at implementation boundaries.

---

# 6. Keep external providers replaceable

External services and datasets may change.

Examples:

- map providers;
- satellite imagery;
- government GIS endpoints;
- weather sources;
- future notification providers.

Normalize provider data at the boundary.

Do not let provider-specific types, response shapes, or errors leak through the application.

Do not create provider abstractions unless there is a concrete reason.

---

# 7. Do not over-abstract

Avoid:

- unnecessary factories;
- dependency-injection frameworks without need;
- generic repository frameworks;
- wrappers around trivial functions;
- hypothetical interfaces;
- pass-through layers;
- abstractions created only because they are considered “best practice.”

Every layer should have a clear responsibility.

---

# 8. Keep dependency direction clean

Core module behavior should depend on project-owned concepts.

Infrastructure may depend on external libraries.

Avoid circular dependencies.

Avoid reaching directly into another module's internal persistence when a proper boundary exists.

---

# 9. API contracts belong to the project

Cross-process and client/server contracts belong to `@spyro/contracts`.

Use Zod schemas and infer TypeScript types from them.

Do not expose Drizzle table types, raw DB rows, provider objects, or arbitrary library errors as public API contracts.

---

# 10. Validate at boundaries

Validate untrusted input when it enters the system:

- HTTP body/query/params;
- environment variables;
- worker/API messages;
- imported external data where necessary.

Once validated, internal code should rely on its types and invariants.

Do not repeatedly validate the same object internally.

---

# 11. Frontend state ownership is explicit

```text
TanStack Query → backend/server state
TanStack Form  → form state
Zustand        → shared client/UI state
React state    → small component-local state
```

Do not duplicate Query-managed data in Zustand.

Zustand may own selected map feature, active tool, visible layers, selected basemap, panels, and other shared UI state.

---

# 12. Centralize frontend API access

All frontend HTTP access lives under:

```text
apps/web/src/api/
```

Each resource owns:

- endpoint builders;
- query keys;
- `queryOptions`;
- `mutationOptions`;
- response parsing/validation.

Expose:

```ts
api.sensors;
api.alerts;
api.simulations;
api.fires;
```

Prefer:

```ts
useQuery(api.sensors.list(filters));
useMutation(api.simulations.createIgnition());
```

No scattered raw `fetch()` calls.

No generic `useAPI()` wrapper that hides TanStack Query semantics.

---

# 13. Keep query keys predictable

Use hierarchical, resource-owned key factories.

```text
['sensors']
['sensors', 'list', filters]
['sensors', 'detail', id]
['alerts', 'list', filters]
```

Use the same factories for invalidation.

---

# 14. Forms use TanStack Form

Use TanStack Form + Zod.

Create shadcn field wrappers only when they remove real repeated plumbing.

Keep form state in TanStack Form.

Do not move form drafts into Zustand.

---

# 15. UI uses shadcn/ui + Tailwind CSS

shadcn primitives live in `components/ui`.

Product-specific compositions live outside it.

Prefer composition over heavily modifying reusable primitives.

Do not add Mantine or another competing UI system.

---

# 16. Use date-fns for dates and time

Use `date-fns`.

Rules:

- UTC ISO-8601 at API boundaries;
- PostgreSQL `timestamptz` for absolute timestamps;
- wall-clock time and simulation time stay separate;
- simulation elapsed time is an explicit duration;
- no fake `Date` objects for elapsed simulation time;
- use date-fns for parse/format/compare/arithmetic;
- normalize historical-weather timestamps during preprocessing;
- no Moment/Day.js.

---

# 17. Environment variables are typed configuration

The root `.env` is local and ignored.

The root `.env.example` is committed.

Rules:

- validate env with Zod at startup;
- do not scatter `process.env` reads;
- `VITE_*` is public;
- never put secrets in `VITE_*`;
- new env variable = update `.env.example`, typed schema, and setup docs if relevant;
- do not use env vars for ordinary scenario/application state.

---

# 18. Root pnpm scripts are the supported developer interface

Recurring workflows should have root scripts.

Important commands:

```text
pnpm setup
pnpm dev

pnpm infra:up
pnpm infra:down
pnpm infra:logs

pnpm db:migrate
pnpm db:seed
pnpm db:reset
pnpm db:logs
pnpm db:logs:all
pnpm db:shell
pnpm db:restart

pnpm check:fast
pnpm check
```

Do not make contributors memorize raw Docker, Drizzle, or workspace-filter commands.

---

# Current System Direction

This section preserves the system-design decisions that should not have to be re-explained in every coding session.

## The product is a monitoring app first

The core application owns:

```text
weather
IoT telemetry
GIS/map
anomaly detection
alerts
operational state
```

The fire simulator is a separate subsystem. The monitoring application must remain meaningful without it.

## One current monitored environment

For the MVP there is one current world/environment, not a collection of simulation instances.

```text
current historical weather dataset
current world time
current IoT fleet
current fire state
```

Sensors and telemetry belong to the current environment. Each IoT device has its own sensor ID.

A future dataset/time selector may change the active historical period without changing this model.

## Historical weather baseline

The MVP uses one historical hourly weather dataset for the 5×5 km monitored area.

Initially the same regional baseline may apply across the area. Simulated sensors add small deterministic measurement variation/noise.

Do not invent spatial microclimates the source data does not support.

## IoT is active before fire

The simulated IoT fleet runs continuously.

Before a fire:

```text
historical weather baseline
+ deterministic sensor variation
→ telemetry
```

Fire is an event introduced into the current environment, not the source of normal IoT activity.

## Fire runner is a separate first-class subsystem

Use a dedicated fire runner process.

It owns:

```text
ignition
fire grid/state
propagation
terrain/fuel effects
fire calculation ticks
fire progression output
```

Do not hide this behind a generic incident-provider abstraction just for replaceability.

CONFIG targets two additional tables: static GIS cells and immutable combustion records (`simulationId`, `cellId`, `ignitedAt`, `burnDurationMs`). The runner generates the simulation UUID and keeps execution state in memory; there is no separate simulations table. Historical combustion records do not provide automatic runner recovery. The runner/API enforce the single-active-fire rule.

The contracts and synthetic examples are available in `packages/contracts/src/fires` and `data/fixtures/fire-simulation`. Persistence, runtime commands and visualization are integrated in their respective issues; these foundations do not imply that those flows already exist.

## IoT worker is separate from the fire runner

Use a dedicated IoT worker process.

It owns:

```text
many logical simulated sensors
measurement noise/variation
device health/failures when simulated
telemetry cadence
telemetry batching
```

The fire runner simulates the world. The IoT worker simulates devices observing that world.

## Simulation affects simulated IoT only

A simulated fire may modify the environment observed by **simulated** IoT devices.

It must never modify real IoT telemetry.

```text
fire runner
    ├──→ fire progression → API/Postgres → frontend
    └──→ combustion records → API (distance to burning cells) ← simulated IoT worker

real IoT
    └──→ telemetry API directly
```

## Ground truth is separate from detection

The fire runner knows hidden fire ground truth.

The alert/anomaly system must not read that truth directly.

Required detection path:

```text
fire ground truth
→ environmental effects
→ simulated sensor readings
→ normal telemetry ingestion
→ anomaly detection
→ alerts
```

This separation is required for the demo to prove the monitoring system actually detects the event.

## Runtime communication

Fire integration and alerts use HTTP polling + PostgreSQL/PostGIS ([ADR 0001](docs/adr/0001-alert-detection-and-delivery.md) for alerts).

Do not add Kafka/NATS/WebSockets unless a concrete requirement appears.

Commands:

```text
frontend → API → fire runner
```

Telemetry:

```text
IoT worker → POST /api/telemetry/batch → API → Postgres
```

Fire persistence:

```text
fire runner → API → PostgreSQL/PostGIS combustion records
```

Fire visualization:

```text
frontend/MapLibre → HTTP polling → API → SQL view → cell geometry/state
```

Fire exposure:

```text
IoT worker → GET /api/fires/exposure → PostGIS, per sensor: nearest burning cell distance + weighted burning cells
```

## Fire writes and reads have different shapes

The runner publishes bounded batches of new combustion facts rather than retransmitting or rewriting the full grid each tick. Follow the shared contracts for batch limits, uniqueness and acknowledgements.

The API returns a full snapshot for one `simulationId`, with `asOf` and cells containing `cellId`, GeoJSON `geometry` and `state`. Unlike write batches, reads have no 500-cell limit. MapLibre renders the snapshot through GeoJSON layers.

The display clock is real PostgreSQL time: `ignitedAt` is an absolute UTC timestamp and `burnDurationMs` is a fixed positive integer duration. An ordinary SQL view derives `burning` before the end and `burned` at the exact end, without updating the combustion rows. Use a common `CURRENT_TIMESTAMP` in a short transaction and provide database-derived `asOf` even when no cells are returned.

Stopping the runner process does not freeze those real-time intervals. Explicit stop-command semantics belong to the corresponding US, not an implicit change of clock. No historical replay endpoint is required by CONFIG.

Do not route high-frequency fire rendering through large React rerenders.

## Runtime cadences are independent

Do not tie simulation calculation, frontend rendering, and sensor sampling to one frequency.

Conceptually:

```text
fire calculation tick → advances the runner algorithm
combustion batches    → persist new facts
HTTP polling          → refreshes the map snapshot
IoT sample            → follows its telemetry cadence
```

The browser render rate must not control simulation behavior.

## Fire exposure is one bounded read per tick

Do not network-call every logical sensor on every tick.

The API answers one fact for the whole fleet: each sensor's distance to the nearest burning cell and the distance-weighted count of burning cells (PostGIS, burning state from the SQL view scoped to the runner’s confirmed active simulation). Confirmed idle or starting yields no exposure. A failed runner check returns an API error. The worker owns the effect model (heat, smoke, derived humidity, sensor range) and produces normal simulated telemetry. Do not define a direct runner-to-worker push protocol.

## Fire visualization uses HTTP polling

Poll independently of runner ticks, including when no new cell ignites: an existing combustion can become `burned` solely through elapsed real time.

Keep the last known snapshot during a temporary reception failure and recover a coherent snapshot on the next successful consultation. CONFIG defines the response contract; runtime polling and recovery belong to US-12. Fire does not require SSE or a sequence/delta replay protocol.

---

# Backend Testing Philosophy

# 19. Prioritize behavior and flow tests

For backend modules, prefer testing the **real application flow**.

Default useful test:

```text
HTTP request
    ↓
Express route
    ↓
Zod validation
    ↓
module/service logic
    ↓
Drizzle
    ↓
real PostgreSQL/PostGIS
    ↓
HTTP response
```

Use:

- Vitest;
- Supertest;
- Testcontainers;
- real PostgreSQL/PostGIS.

These tests provide the most confidence that the application actually works.

---

# 20. Backend tests live with the module

Each module owns its tests:

```text
modules/sensors/
├── api.ts
├── schema.ts
├── database.ts
├── service.ts   # optional
└── tests/
    ├── sensors.integration.test.ts
    └── sensors.unit.test.ts
```

Shared backend test infrastructure may live under:

```text
apps/api/test/
```

Examples:

- Testcontainers setup;
- DB reset helpers;
- common factories;
- test app creation.

---

# 21. Test PostgreSQL/PostGIS for real

Do not mock the database for primary backend flow tests.

Tests should catch:

- invalid constraints;
- incorrect queries;
- broken relationships;
- migration/schema mismatches;
- uniqueness problems;
- transaction behavior;
- PostGIS query mistakes;
- incorrect persistence.

For writes, important tests should verify:

```text
HTTP response
+
resulting database state
```

---

# 22. Testcontainers lifecycle

Testcontainers is the only database option for tests, locally and in CI.
Never connect tests to the development database or a supplied application database URL.
If Docker is unavailable, database tests fail; there is no fallback or automatic skip.

Do not start a new DB container for every test.

Preferred lifecycle:

```text
start one PostGIS container
→ run migrations once
→ run tests
→ reset application tables between tests
→ stop container
```

Run integration tests serially initially if needed.

Parallelize only if test time becomes a real problem.

---

# 23. Mock at external boundaries

Do not call public government services or other third-party APIs from normal automated tests.

Use deterministic fixtures or fakes at the boundary.

Do not mock internal application methods merely to make tests easier.

Mock what we do not control.

Test what we do control together whenever practical.

---

# 24. Use unit tests where they provide real value

Unit tests are useful for:

- fire propagation;
- anomaly detection;
- simulation clock;
- sensor-value generation;
- geographic calculations;
- interpolation;
- parsers;
- normalization;
- deterministic random logic;
- algorithms with many edge cases.

Do not write many unit tests for trivial getters, pass-through wrappers, or simple service methods already covered by flow tests.

Test behavior, not implementation details.

---

# 25. Test meaningful edge cases

MVP does not mean ignoring edge cases.

Examples:

```text
invalid request
resource not found
duplicate operation
invalid state transition
DB uniqueness conflict
malformed telemetry batch
empty result
invalid ignition location
missing sensor
```

Use judgment.

A typical module should cover:

```text
happy path
+
important invariants
+
important failure paths
```

---

# 26. Frontend tests live with the feature

Frontend feature tests are colocated:

```text
features/sensors/
├── SensorLayer.tsx
├── SensorDetails.tsx
└── tests/
    ├── SensorLayer.test.tsx
    └── SensorDetails.test.tsx
```

Shared frontend test infrastructure:

```text
apps/web/src/test/
```

Examples:

- RTL setup;
- MSW handlers;
- common render helper;
- factories.

---

# 27. Frontend tests focus on user behavior

Use React Testing Library + MSW.

Test:

- visible output;
- user interactions;
- loading/error states;
- mutation results;
- important state transitions.

Avoid tests coupled to private component implementation.

Do not test TanStack Query or React internals.

---

# 28. Test MapLibre at the right level

Use:

- unit tests for pure map-data transformations;
- component tests for surrounding controls/panels;
- Playwright for actual map interaction.

Do not spend large amounts of time forcing full WebGL behavior into jsdom.

---

# 29. Keep E2E tests small

Playwright is for critical integrated flows.

Good examples:

- application loads;
- map loads;
- sensor fleet appears;
- sensor inspection works;
- simulation starts;
- ignition point can be added;
- alert appears.

Do not create hundreds of browser tests.

---

# 30. Tests should be deterministic

Tests must not depend on:

- live weather;
- live government endpoints;
- uncontrolled random values;
- local machine timezone;
- test execution order.

Use fixed seeds, fixtures, explicit timestamps, deterministic deployments, and deterministic scenario inputs.

---

# 31. Do not test implementation details unnecessarily

Prefer:

```text
given input
→ observable behavior
```

over assertions about private function calls.

Tests should survive harmless refactors.

---

# 32. Test error behavior explicitly

Important API error tests should assert:

- HTTP status;
- stable application error code;
- response shape;
- DB state when relevant.

Frontend tests should verify meaningful error UI states.

---

# Data and Database

# 33. Business logic belongs in TypeScript

PostgreSQL/PostGIS should stay dumb about application behavior.

Application code owns:

- workflows;
- state transitions;
- simulation behavior;
- anomaly detection;
- alert decisions;
- business rules.

Avoid:

- triggers implementing workflows;
- stored procedures implementing application behavior;
- alert/anomaly decisions or propagation workflows in SQL;
- hidden database-side side effects.

Explicit fire-display exception: a read-only ordinary SQL view may derive `burning`/`burned` from immutable ignition timestamps and durations using database real time. This does not move ignition commands, propagation or detection into SQL, and requires no trigger or background status updates.

---

# 34. The database still owns data integrity

Use PostgreSQL for:

```text
PRIMARY KEY
FOREIGN KEY
NOT NULL
UNIQUE
CHECK
indexes
transactions
spatial indexes
```

Application validation provides good errors.

Database constraints provide final protection.

---

# 35. Spatial querying belongs in PostGIS

Use PostGIS for efficient geospatial operations such as:

```text
ST_DWithin
ST_Intersects
ST_Contains
GiST indexes
```

This is querying, not business logic.

Do not reimplement spatial primitives in TypeScript.

---

# 36. Use transactions when a flow must succeed atomically

Use a transaction when partial completion would create invalid or confusing state.

Do not wrap every function in a transaction automatically.

---

# 37. Design writes to tolerate retries

Use uniqueness, conflict handling, and transactions where appropriate.

Do not assume an endpoint is called exactly once.

Do not build a generalized idempotency platform unless required.

---

# 38. Migrations are part of the code

All schema changes use migrations.

Review them like application code.

Do not manually change shared/production schemas.

Avoid destructive migrations unless explicitly required and understood.

---

# 39. Indexes must serve real queries

Do not add speculative indexes.

Add indexes for real query patterns or measured performance needs.

Likely examples:

```text
telemetry(sensor_id, observed_at)
GiST(sensor.location)
```

---

# 40. Avoid ORM dogma

Drizzle is a convenience.

Use raw SQL when clearer or necessary, especially for PostGIS.

Do not fight the ORM to avoid a straightforward SQL query.

---

# Error Handling

# 41. Fail explicitly

Do not silently swallow errors.

Expected errors become meaningful application errors.

Unexpected errors propagate to central logging/error handling.

Avoid returning `null` from catches unless `null` is truly intended behavior.

---

# 42. Keep API errors stable

Use stable project-owned error codes.

Examples:

```text
VALIDATION_ERROR
SENSOR_NOT_FOUND
SIMULATION_NOT_FOUND
INVALID_IGNITION_LOCATION
CONFLICT
INTERNAL_ERROR
```

Frontend behavior may depend on `code`, not message text.

---

# 43. Centralize API error serialization

Use one central Express error handler.

Unexpected errors are logged with useful context.

Never expose internal stack traces to clients.

---

# 44. Request IDs are part of debugging

Every HTTP request should have a request ID.

Use it in request logs, error logs, and API error responses.

---

# Engineering Quality

# 45. Prefer boring, understandable code

Prefer:

- explicit behavior;
- predictable naming;
- small focused functions;
- straightforward control flow;
- conventional TypeScript;
- established project patterns.

Avoid cleverness that saves lines but obscures behavior.

---

# 46. Reuse before duplicating significant behavior

Before implementing something substantial, check for existing:

- utilities;
- validation infrastructure;
- database helpers;
- error patterns;
- logging patterns;
- API conventions;
- Query key patterns;
- form wrappers;
- test factories.

Do not create competing ways to solve the same problem without a reason.

---

# 47. Do not force reuse

Similar code is not automatically the same concept.

Prefer domain clarity over eliminating every duplicated line.

Extract shared behavior when its reusable responsibility is clear.

---

# 48. Keep functions focused

A function should not simultaneously parse HTTP, generate telemetry, query Postgres, apply anomaly rules, and format a response.

Separate meaningful responsibilities.

Do not split simple logic into meaningless one-line wrappers either.

---

# 49. Avoid premature optimization

Do not add Redis, Kafka, NATS, Kubernetes, distributed workers, custom caches, search clusters, or specialized databases for hypothetical scale.

Simple correct code comes first.

Measure before changing architecture.

---

# 50. Avoid dependency sprawl

Before adding a dependency:

1. check whether the project already has a solution;
2. confirm the problem is meaningful;
3. prefer maintained established packages;
4. explain why it is needed.

Do not replace existing libraries without an explicit reason.

---

# 51. Keep diffs reviewable

Do not combine:

```text
feature
+
large unrelated refactor
+
dependency upgrades
+
mass formatting
```

in one change.

Keep unrelated cleanup separate.

---

# 52. Comments explain why, not what

Bad:

```ts
// Get the sensor
const sensor = await getSensor(id);
```

Useful:

```ts
// Simulation time stays separate from wall-clock time
// so replayed scenarios remain deterministic.
```

Prefer self-explanatory code first.

---

# 53. Do not invent requirements

Do not add speculative fields, future workflows, configurability, infrastructure, or stretch goals without a current requirement.

Surface material architecture decisions instead of silently guessing.

---

# Worker and Simulation Rules

# 54. One worker represents many logical IoT sensors

Never model:

```text
1 sensor = 1 process
1 sensor = 1 container
1 sensor = 1 Kubernetes pod
```

The worker keeps many logical sensor states in memory.

---

# 55. The worker uses the real ingestion API

The worker sends bounded telemetry batches through:

```text
POST /api/telemetry/batch
```

The API validates and persists them.

The worker never writes directly to PostgreSQL.

---

# 56. Do not build a broker inside the worker

For MVP, telemetry may be lossy during temporary API failure.

Keep retries and buffers bounded.

Never create an unbounded in-memory queue.

Do not add Kafka/NATS/MQTT unless a concrete requirement justifies it.

---

# 57. Preserve simulation determinism

Where practical, the same scenario, sensor deployment, historical weather, random seed, and ignition input should reproduce the same behavior.

Avoid hidden nondeterminism in core simulation logic.

---

# 58. Ground truth is separate from sensor observations

The simulation engine knows the hidden fire state.

The anomaly/alert system must not read that state directly.

Alerts should come from sensor telemetry.

---

# 59. Keep the simulation scientifically modest

The MVP is a plausible simulation, not a scientific prediction product.

Do not silently expand it into CFD, complete atmospheric modeling, full FBP/FWI, detailed smoke dispersion, or microclimate simulation.

---

# GIS and Data Rules

# 60. Real GIS describes the environment

Static GIS includes monitored boundary, elevation, slope, vegetation/fuel, waterways, and roads/trails.

Large source datasets are preprocessed offline.

The running app consumes a small project dataset.

---

# 61. Static sensor context is not telemetry

Elevation, slope, vegetation/fuel, and nearby geography are derived from sensor position and GIS.

Do not repeat them in every telemetry row without a concrete reason.

---

# 62. Keep raw GIS data out of Git

Large source downloads belong under ignored `data/raw/`.

Commit small processed subsets only when repository size and licensing allow it.

Document source and preprocessing.

---

# 63. Keep source-of-truth categories clear

Be explicit about:

```text
real static GIS
real historical weather
simulated ground truth
simulated sensor observation
derived alert state
```

Do not blur these categories.

---

# 64. Time concepts must stay explicit

Do not silently mix:

```text
wall-clock timestamp
historical scenario timestamp
simulation elapsed duration
```

A replayed scenario should not accidentally depend on the current real date/time.

---

# Map Rules

# 65. Map Rendering: DOM Markers for Sensors, GeoJSON for Fire Grid

Use:

```text
IoT Sensors (50–200 nodes)      → MapLibre DOM Markers + Tailwind (allows CSS pulsing beacons, hover scale, rich HTML popups)
Fire Propagation (1000s cells)  → GeoJSON source + MapLibre fill/line layer (high-performance GPU spatial surface)
```

Do not create thousands of React DOM markers for fire cells (use GeoJSON layers).
For IoT sensors (≤ 200 items), DOM markers provide reliable synchronization, rich Tailwind animations (alarms, selection halo), and zero WebGL style-loading race conditions.

---

# 66. Keep map UI state separate from server state

Map selection/tool state belongs in local/Zustand state.

Actual sensor/alert/simulation data belongs in TanStack Query.

Do not turn the map store into a second backend cache.

---

# Security and Trust Boundaries

# 67. Never trust the client with invariants

Important rules belong on the backend.

Frontend validation improves UX but is not enforcement.

Examples include allowed simulation transitions, valid ignition locations, and telemetry batch shape.

---

# 68. Authentication and authorization are separate

If auth is added later, being logged in does not imply permission to perform every operation.

Do not add complex auth/RBAC until it is actually required.

---

# 69. Secrets stay server-side

Do not expose secrets through `VITE_*`, client bundles, logs, or committed files.

---

# Changes Made by AI / Automated Contributors

# 70. Preserve existing project conventions

Before implementing a feature, inspect nearby code.

Follow existing file naming, module organization, imports, TypeScript style, validation, database, errors, API/query, and testing patterns.

Do not introduce a new architecture because another one is fashionable.

---

# 71. Explain architectural changes

Before introducing a major abstraction, dependency, database pattern, external service, infrastructure process, or significant refactor, explain:

```text
what problem it solves
why the current approach is insufficient
what alternatives exist
why this approach is preferable
```

Do not quietly redesign the project.

---

# 72. Keep automated changes reviewable

Do not combine feature work with unrelated cleanup, dependency upgrades, or mass formatting.

Do not create files/layers that were not required.

---

# 73. Test before declaring work complete

Run the smallest relevant tests first.

```text
module test
→ related frontend test
→ check:fast
→ full check when appropriate
```

For significant changes before review:

```bash
pnpm check
```

Do not claim a feature works without running the tests that exercise it.

---

# Test Coverage

## Coverage is a hard CI gate

The repository requires at least **70% global coverage** for:

```text
statements >= 70%
branches   >= 70%
functions  >= 70%
lines      >= 70%
```

Coverage must include application source even when a file is never imported by a test.

Do not exclude application code from coverage merely to satisfy the threshold.

The goal is not to game coverage. Continue prioritizing meaningful behavior, flow, edge-case, and integration tests.

Expected coverage surface includes:

```text
apps/api/src/**/*.ts
apps/web/src/**/*.{ts,tsx}
apps/iot-worker/src/**/*.ts
apps/fire-runner/src/**/*.ts
packages/contracts/src/**/*.ts
```

Exclude only things that should not count as application behavior, such as:

```text
tests/**
**/*.test.*
**/*.spec.*
**/*.d.ts
generated code
migration files
build/tooling configuration
```

`pnpm test:coverage` must exit non-zero when any global threshold is below 70%.

GitLab CI must run the coverage command, and the merge request must fail when the threshold is not met.

# GitLab Workflow

# 74. Protect `main`

Use protected `main`, merge requests, required CI, at least one review/approval, and squash-on-merge unless there is a reason not to.

Avoid elaborate GitFlow.

---

# 75. Keep merge requests focused

Each MR should solve one reasonably focused problem.

Include appropriate tests.

Avoid unrelated formatting/refactors.

Include screenshots or short video for meaningful UI changes when useful.

---

# 76. CI and local commands should match

GitLab CI should call repository pnpm scripts.

Do not duplicate long CI-only commands developers cannot reproduce locally.

---

# Documentation

# 77. Docs must be extremely concise

`AGENTS.md` is the comprehensive engineering-rules file.

Other docs should be short.

Prefer bullets, commands, small tables, and short examples.

Link here instead of duplicating rules.

---

# 78. Update docs when behavior changes

Update relevant docs in the same MR when changing supported pnpm commands, env vars, architecture/process boundaries, testing conventions, or frontend state ownership.

Delete stale documentation.

---

# 79. ADRs are for meaningful decisions only

Use ADRs when future contributors are likely to ask why an important architectural choice was made.

Keep ADRs short.

---

# Guiding Principle

# 80. Prefer the simplest solution that preserves good boundaries

When multiple solutions are valid, prefer the one that is:

```text
simpler
+
easy to understand
+
easy to test
+
easy to replace
+
consistent with the existing codebase
```

Build the system needed for this semester's product.

Do not build the architecture of a hypothetical nationwide production platform before the MVP exists.
