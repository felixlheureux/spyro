# Database, Migrations & Seed Data

This guide covers database management, working with migrations in Drizzle ORM, best practices for schema design with PostGIS, and how seed data operates in local development.

---

## 1. Overview & Architecture

The platform uses **PostgreSQL 18 + PostGIS 3.6** paired with **Drizzle ORM** and **Drizzle Kit**.

- **Container infrastructure:** Defined in `docker/compose.yaml` (service `db`, port `5432`).
- **Database schema definitions:** Colocated with domain modules in `apps/api/src/modules/**/schema.ts` (e.g. `src/modules/sensors/schema.ts`); module queries live in `database.ts`.
- **Migration files:** Generated SQL scripts in `apps/api/drizzle/`.
- **Migration runner:** `apps/api/src/platform/database/migrate.ts`.
- **Seed script:** `apps/api/src/platform/database/seed.ts`.
- **Drizzle configuration:** `apps/api/drizzle.config.ts`.

---

## 2. Seeded Data for Development

Local development relies on a deterministic dataset to ensure repeatable behavior across restarts, testing, and UI validation.

### What is Seeded

The seed script (`apps/api/src/platform/database/seed.ts`) populates two tables:

1. **Sensors (`sensors` table)**:
   - **Quantity:** 100 IoT sensor stations, active by default.
   - **Identifiers:** `SN-TREMBLANT-001` through `SN-TREMBLANT-100`.
   - **Geographic Area:** Mont-Tremblant 5×5 km monitoring zone (`data/fixtures/monitored-area.json`):
     - Longitude: `[-74.52, -74.48]`
     - Latitude: `[46.185, 46.215]`
   - **Coordinate format:** Point geometry `[longitude, latitude]` with SRID 4326.
   - **Disablement:** The seed does not set `disabled_at`; sensors remain active (`NULL`) until manually deactivated.
   - **Placement:** Deterministic pseudo-random distribution using a fixed PRNG seed (`42`). Every run places sensors at the exact same coordinates.
   - **Water and road avoidance:** Candidate locations on mapped water or within 25 m of its shoreline, or within 15 m of a mapped road, are rejected. The offline OSM fixtures are [`data/fixtures/sensor-placement/water-areas.json`](../data/fixtures/sensor-placement/water-areas.json) and [`data/fixtures/sensor-placement/transport-routes.json`](../data/fixtures/sensor-placement/transport-routes.json); see their metadata and the [OpenStreetMap copyright page](https://www.openstreetmap.org/copyright).

2. **Baseline Telemetry (`telemetry` table)**:
   - 1 initial baseline reading per sensor at timestamp `now`.
   - Realistic environmental ranges:
     - **Temperature:** 20.0 °C – 24.0 °C (22 ± 2 °C)
     - **Humidity:** 40.0% – 50.0% (45 ± 5%)
     - **Wind Speed:** 12.0 – 18.0 km/h (15 ± 3 km/h)
     - **Wind Direction:** 0° – 359°
     - **PM2.5 (`smoke`):** 0.000–0.050 µg/m³ (synthetic demonstration values).
     - **Battery Level:** 90% – 99%

### How Seed Data Interacts with the Dev Stack

- **Normal startup:** `pnpm dev` runs `pnpm db:prepare` after migrations, before starting services. An empty sensor table gets the fleet and initial telemetry in one transaction; an existing fleet is left untouched. The idempotent generator prepares the current fire grid without deleting history. Preparation errors stop startup.
- **Initial Setup:** `pnpm setup` runs `pnpm db:seed` automatically after starting PostGIS and applying migrations.
- **Continuous Simulation:** When `pnpm dev` (or `pnpm dev:iot`) runs, the IoT worker (`apps/iot-worker`) continuously discovers all sensors from the API (`GET /api/sensors`), including disabled ones, and periodically streams live telemetry batches to `POST /api/telemetry/batch`.
- **Alerts:** The seed creates no alerts. `pnpm db:seed` deletes the sensors, so their alerts are removed by the `ON DELETE CASCADE` foreign key. New alerts come from the telemetry batches (see [Architecture — Alerts](ARCHITECTURE.md#alerts)).
- **Visual Inspection:** Seeded sensors immediately appear on the MapLibre GL map at [http://localhost:3000](http://localhost:3000). Selecting a sensor shows its details (latest telemetry and history) in the side panel.

### Seeding Commands

```bash
# Prepare missing data without resetting existing data (requires migrated database)
pnpm db:prepare

# Seed sensors and initial baseline telemetry (clears existing sensors & telemetry first)
pnpm db:seed

# Reset database volume, re-run all migrations, and re-seed
pnpm db:reset

# Hard nuke: drop containers + volumes, boot fresh PostGIS, migrate, and seed
pnpm db:nuke
```

### Inspecting Seeded Data

- **Drizzle Studio (Browser UI):**

  ```bash
  pnpm db:studio
  ```

  Opens [https://local.drizzle.team](https://local.drizzle.team) connected to your local PostGIS instance.

- **Interactive `psql` shell:**

  ```bash
  pnpm db:shell
  ```

  Example queries:

  ```sql
  SELECT code, ST_AsText(location), disabled_at FROM sensors LIMIT 5;
  SELECT COUNT(*) FROM telemetry;
  SELECT type, severity, status, last_detected_at FROM alerts WHERE status <> 'resolved';
  ```

- **REST API:**
  ```bash
  curl http://localhost:8080/api/sensors
  ```

---

## 3. Database Migrations

All schema changes must be managed through versioned SQL migrations generated by Drizzle Kit. Never modify tables manually in `psql` or Drizzle Studio.

### Migration Commands

| Command            | Purpose                                                                                                                                      |
| :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm db:generate` | Compares TypeScript schemas in `src/modules/**/schema.ts` against `apps/api/drizzle/` and generates a new timestamped `.sql` migration file. |
| `pnpm db:migrate`  | Runs pending SQL migrations against your running PostgreSQL/PostGIS database.                                                                |
| `pnpm db:studio`   | Launches Drizzle Studio to view tables, relations, and schemas.                                                                              |
| `pnpm db:reset`    | Drops volume, recreates DB container, runs migrations, and seeds.                                                                            |
| `pnpm db:nuke`     | Total wipeout of Docker containers and volumes, boots fresh DB, migrates, and seeds.                                                         |

---

## 4. Step-by-Step Migration Workflow

Follow this procedure when creating or changing a database table:

### Step 1: Update the Schema in TypeScript

Edit or create the schema file in the relevant domain module:

```text
apps/api/src/modules/<module>/schema.ts
```

Example (defining a new table in Drizzle with PostGIS):

```ts
import { pgTable, uuid, varchar, timestamp, geometry, index } from 'drizzle-orm/pg-core';

export const fires = pgTable(
  'fires',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: varchar('code', { length: 64 }).notNull().unique(),
    origin: geometry('origin', { type: 'point', mode: 'tuple', srid: 4326 }).notNull(),
    status: varchar('status', { length: 32 }).notNull().default('active'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('fires_origin_idx').using('gist', table.origin)],
);
```

### Step 2: Generate the Migration SQL

Run the generator from the repository root:

```bash
pnpm db:generate
```

This updates `apps/api/drizzle/meta/_journal.json` and creates a new migration file such as:

```text
apps/api/drizzle/0001_add_fires_table.sql
```

### Step 3: Inspect and Review the Generated SQL

Open the generated `.sql` file in `apps/api/drizzle/` and verify:

- Table, column, and constraint names match project conventions (`snake_case` in SQL).
- PostGIS types and SRID are correct (`geometry(Point, 4326)`).
- Proper indexes exist (e.g. GiST for spatial columns, B-tree for foreign keys).
- Constraints (`NOT NULL`, `UNIQUE`, `REFERENCES ... ON DELETE CASCADE`) are present.

### Step 4: Apply Migration Locally

Ensure Docker PostGIS is running (`pnpm infra:up`), then apply:

```bash
pnpm db:migrate
```

The migration runner (`apps/api/src/platform/database/migrate.ts`):

1. Ensures the `postgis` extension exists (`CREATE EXTENSION IF NOT EXISTS postgis;`).
2. Applies all unapplied migrations recorded in Drizzle's migration table.

### Step 5: Update Seeds & Test Fixtures (if applicable)

If you added required (`NOT NULL` without default) columns or new tables:

- Update `apps/api/src/platform/database/seed.ts`.
- Update test helpers in `apps/api/test/support/test-db.ts` (e.g. table truncation in `resetDatabase()`).

### Step 6: Verify with Integration Tests

Run the backend integration test suite:

```bash
pnpm test:integration
```

> [!NOTE]
> Integration tests run in an isolated PostGIS container managed by **Testcontainers** (`apps/api/test/global-setup.ts`). Testcontainers automatically runs all migrations from `apps/api/drizzle/` before executing tests. If your migration is broken, integration tests will catch it immediately.

### Step 7: Commit the Migration Files

Always commit both the generated `.sql` file and the updated `apps/api/drizzle/meta/_journal.json` alongside your code changes.

---

## 5. Database Best Practices

These guidelines adhere strictly to the engineering rules defined in [`AGENTS.md`](../AGENTS.md):

### A. Schema Design & Constraints

1. **PostgreSQL owns data integrity (Rule 34):**
   - Use `PRIMARY KEY`, `NOT NULL`, `UNIQUE`, and `CHECK` constraints.
   - Use foreign keys with explicit cascade behaviors (e.g. `onDelete: 'cascade'`).
   - Use UUID primary keys generated by Postgres (`uuid('id').primaryKey().defaultRandom()`).
2. **Business logic belongs in TypeScript, not SQL (Rule 33):**
   - Do NOT use triggers or stored procedures for application workflows.
   - Keep PostgreSQL/PostGIS dumb about business rules (anomaly detection, alerts, simulation logic).
3. **Timestamps use `timestamptz` (Rule 16):**
   - Always define timestamps as `timestamp('...', { withTimezone: true })`.
   - API contracts use UTC ISO-8601 strings.
   - Separate wall-clock time from simulation elapsed time.

### B. Spatial Data & PostGIS

1. **Spatial querying belongs in PostGIS (Rule 35):**
   - Store coordinates using PostGIS geometry:
     ```ts
     geometry('location', { type: 'point', mode: 'tuple', srid: 4326 }).notNull();
     ```
   - Tuple mode accepts `[longitude, latitude]` arrays matching GeoJSON convention.
   - Always add a GiST index for spatial columns:
     ```ts
     (table) => [index('sensors_location_idx').using('gist', table.location)];
     ```
   - Use PostGIS spatial functions (`ST_DWithin`, `ST_Intersects`, `ST_Contains`) via SQL templates in Drizzle. Do NOT reimplement spatial queries in TypeScript.

### C. Migration Hygiene & Operations

1. **Migrations are code (Rule 38):**
   - Review generated SQL migrations like application code.
   - Never edit a migration that has already been pushed to Git or run in shared environments.
   - If a schema change requires alteration, generate a new forward migration.
2. **Indexes must serve real queries (Rule 39):**
   - Do not add speculative indexes.
   - Add indexes for proven query patterns:
     - GiST for spatial filtering (`location`).
     - Composite B-tree for time-series lookups (`(sensor_id, observed_at)`).
     - B-tree on standalone ordering columns (`observed_at`).
3. **Avoid destructive migrations:**
   - Avoid dropping columns or tables without prior deprecation.
   - When adding a `NOT NULL` column to an existing table, provide a default value or migrate data in phases.
4. **Local DB recovery:**
   - If your local development database falls out of sync with migration history, run:
     ```bash
     pnpm db:reset
     # or for a fresh container + volume:
     pnpm db:nuke
     ```
