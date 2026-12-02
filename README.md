# Spyro

Real-time wildfire monitoring console and fire-spread simulator over a 5×5 km sector near Mont-Tremblant. Combines a 100-sensor simulated IoT fleet, telemetry-based anomaly detection, PostGIS spatial querying, and a weather-aware fire propagation engine.

**Live demo:** [spyro.lheureux.xyz](https://spyro.lheureux.xyz/) (self-hosted on a home server; telemetry, alerts, and fire history reset nightly at midnight `America/Toronto` time)

![Spyro monitoring console during an active fire simulation](docs/assets/spyro-console.jpg)

_Live monitoring console on the OpenTopoMap layer: 100 active sensors with severity-colored status markers, a 50 m fire-spread grid showing burning and burned cells, real-time telemetry and history charts in the side panel, and incoming anomaly alerts._

## Role & Ownership

Spyro began as a university team project and was later packaged and self-hosted as an open-source portfolio system. Across the project, I served as **Team Lead, Tech Lead, and System Designer**:

- **Architecture & Stack Selection:** Designed the multi-process monorepo (`web`, `api`, `iot-worker`, `fire-runner`), chosen technologies (PostGIS, Drizzle, MapLibre GL, TanStack Query/Form, Zustand, Zod contracts), and database/testing conventions.
- **System & Domain Design:** Designed the decoupling between hidden fire ground truth and telemetry-based anomaly detection, the immutable combustion log with a SQL real-time display clock, and the deterministic GIS sensor/grid generation pipeline.
- **UI/UX Design:** Designed the non-scrolling, map-first operator console, alert notification prioritization, sensor telemetry history inspection, and fire-ignition overlay workflow.
- **Team Coordination & DevOps:** Coordinated engineering milestones, code reviews, and CI quality gates, and built and deployed the self-hosted production stack (`docker/compose.prod.yaml`, Caddy, Cloudflare Tunnel, nightly reset) on a personal Linux home server.

## Engineering Highlights

### Decoupled Fire Ground Truth and Anomaly Detection

The alert system never reads hidden fire state directly. To ensure the monitoring pipeline detects wildfires purely from sensor observations:

1. The **fire runner** advances propagation in memory and persists new cell combustions to the API.
2. Each tick, the **IoT worker** queries `GET /api/fires/exposure`, where **PostGIS** computes every sensor's distance to the nearest burning cell edge and a distance-weighted count of burning cells (halved every 75 m).
3. The worker transforms exposure into physical sensor effects—exponential heat decay (+500 °C at the fire edge, halved every 5 m based on CSIRO WF09021), relative humidity drop via the Magnus saturation vapour pressure formula, and additive PM2.5 smoke (500 µg/m³ per weighted cell), clamped to low-cost hardware bounds (SHT31 ≤ 125 °C, PMS5003 ≤ 1000 µg/m³)—and posts normal telemetry batches.
4. The **API** evaluates each active sensor against its own 5-minute rolling average (minimum 60 readings) using fixed physical deltas (+3 / +6 / +10 °C, −10 / −15 / −20 % RH) and PM2.5 levels (35 / 55 / 150 µg/m³). Single-signal anomalies cap at `warning`; `critical` requires multi-signal corroboration on the same reading or a temperature above 45 °C. A partial unique index enforces one unresolved alert per sensor and type (`active` → `acknowledged` → `resolved`).

### Geospatial Grid & Immutable Combustion Log

- **50 m Fire Grid:** `pnpm db:seed:grid` generates an 8,277-cell (93 × 89) metric grid (`EPSG:32618`) from local OpenStreetMap water polygons, classifying water barriers with `ST_Covers` while preserving islands and serving WGS84 GeoJSON (`EPSG:4326`).
- **Deterministic Sensor Fleet:** 100 sensors (`SN-TREMBLANT-001` through `SN-TREMBLANT-100`) are placed deterministically (`seed = 42`) while rejecting locations on water, within 25 m of shorelines, or within 15 m of mapped roads.
- **Append-Only State & SQL Clock:** The fire runner propagates across 8 neighbours using distance and the ignition weather snapshot (temperature, relative humidity, directional wind), burning each land cell for 10 s. Rather than mutating grid rows every tick, it submits bounded batches (≤ 500) of immutable `(simulation_id, cell_id, ignited_at, burn_duration_ms)` records. A read-only SQL view derives `burning` vs. `burned` against `CURRENT_TIMESTAMP` on read.

### Map-First Operator Console

- **Full-Viewport GIS UI:** Built with MapLibre GL supporting OpenTopoMap, OpenFreeMap Streets, and Esri World Imagery basemaps with toggleable sensor, fire, and 5×5 km boundary overlays.
- **Telemetry Inspection:** Live 1-second sensor updates and 1 h / 6 h / 12 h / 24 h history charts (bucketed in SQL up to 1,000 points, aligned to UTC, with circular-mean wind direction and a wind rose).
- **Alert Triage & VoIP Dialer:** Top-3 severity-prioritized toast notifications with a collapsed overflow summary, an Alerts tab grouped by sensor with filtering and bulk resolution, and an optional WebRTC phone dialer powered by the Twilio Voice SDK.

### Self-Hosted Home Server Deployment

The production demo runs on a single Linux VM behind a Cloudflare Tunnel (`docker/compose.prod.yaml`):

```text
Browser → Cloudflare (HTTPS) → Tunnel → cloudflared → Caddy (/ & /api) → Express API
                                                                          ├── PostGIS 18 / 3.6
                                                                          ├── Fire Runner
                                                                          ├── IoT Worker
                                                                          └── Nightly Reset
```

- **Zero Exposed Host Ports:** `cloudflared` connects outbound to Cloudflare and proxies internally to Caddy; no ports are opened on the VM or router.
- **Remote Build over SSH:** `pnpm deploy:up` (`scripts/deploy.mjs`) drives Docker Compose on the home server over SSH and builds images directly on the VM without an external container registry.

## Architecture

```text
packages/
├── contracts/       Shared Zod schemas and TypeScript contracts
└── weather/         Historical hourly weather dataset and interpolation

apps/
├── web/             React 19 + MapLibre GL operator console
├── api/             Express 5 API, Drizzle ORM, anomaly detection, PostGIS queries
├── iot-worker/      Simulated 100-sensor fleet with deterministic noise and fire exposure
└── fire-runner/     In-memory 8-neighbour fire spread engine and HTTP command server
```

Runtime data flow:

```text
@spyro/weather ──→ IoT Worker ──→ POST /api/telemetry/batch ──→ Postgres ──→ Anomaly Detection ──→ Alerts
      │                                                                                              │
      └──→ Fire Runner ←── Commands ── API ←── Map Console ←────────── 1s HTTP Polling ──────────────┘
               │                        │
               └── Combustions ─────────┴──→ PostGIS (SQL state view & sensor exposure)
```

## Tech Stack

| Layer            | Technologies                                                                                                            |
| :--------------- | :---------------------------------------------------------------------------------------------------------------------- |
| Frontend         | React 19, TypeScript, Vite, MapLibre GL, TanStack Query, TanStack Form, Zustand, Tailwind CSS, shadcn/ui, Recharts      |
| Backend          | Node.js 24, Express 5, Drizzle ORM, PostgreSQL 18, PostGIS 3.6, Zod, Pino, Twilio Voice SDK (optional)                  |
| Simulation & GIS | Custom 8-neighbour fire-spread engine, CSIRO WF09021 / Magnus fire-effect model, OpenStreetMap offline GeoJSON fixtures |
| Testing          | Vitest, Supertest, Testcontainers (real PostGIS), React Testing Library, MSW, Lefthook (70% global coverage gate)       |
| Infrastructure   | pnpm workspaces, Docker Compose, Caddy, Cloudflare Tunnel (`cloudflared`)                                               |

## Running Locally

Prerequisites: Git, [nvm](https://github.com/nvm-sh/nvm), and [Docker Desktop](https://www.docker.com/products/docker-desktop/) (running).

```bash
git clone https://github.com/felixlheureux/spyro.git
cd spyro
nvm install && nvm use
corepack enable
pnpm install
cp .env.example .env
pnpm dev
```

Open <http://localhost:3000>. `pnpm dev` starts PostGIS in Docker, runs migrations, seeds the 100-sensor fleet and 50 m fire grid if missing, and launches the API (`8080`), Web UI (`3000`), IoT worker, and fire runner (`8081`).

Useful commands:

```bash
pnpm check:fast       # Lint, typecheck, and unit/frontend tests (no Docker required)
pnpm check            # Full check including PostGIS integration tests and web build
pnpm test:coverage    # Run test suite with 70% global coverage thresholds
pnpm demo:alerts      # Inject synthetic anomalous readings to trigger alerts
```

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Setup Guide](docs/SETUP.md)
- [Local Development](docs/LOCAL_DEVELOPMENT.md)
- [Database & Migrations](docs/DATABASE.md)
- [Self-Hosted Deployment](docs/DEPLOYMENT.md)
- [Testing](docs/TESTING.md)
- [UI Guidelines](docs/UI-GUIDELINES.md)
- [ADR 0001 — Alert Detection and Delivery](docs/adr/0001-alert-detection-and-delivery.md)

## License

[MIT](LICENSE)
