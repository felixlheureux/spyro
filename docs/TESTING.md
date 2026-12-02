# Testing

## Backend

Tests live with each module:

```text
modules/sensors/tests/
modules/telemetry/tests/
modules/alerts/tests/
```

Module shape:

```text
api.ts
schema.ts
database.ts
service.ts   # optional
tests/
```

Shared Testcontainers/setup helpers:

```text
apps/api/test/
```

Default integration flow:

```text
HTTP → Express → Zod → module → Drizzle → real PostGIS → response
```

Use Vitest + Supertest + Testcontainers.

- Local database tests use a disposable PostGIS container managed by Testcontainers. Docker must be running. In CI, `TEST_DATABASE_URL` selects the job's PostGIS service instead.
- Each integration run uses an isolated test database; migrations run once.
- The app receives the container URL before its database connection is initialized.
- Tests run serially, reset tables between cases and close connections. Testcontainers stops the local container; GitLab cleans up its CI service.
- Application `DATABASE_URL` values are ignored by database tests. Database startup or migration failures fail the run.
- Pure unit tests run without Docker through `pnpm check:fast`.

GitLab coverage uses a `postgis/postgis:18-3.6` service and runs on the `calcul1` runner, following the configuration in `dev`. The other runner has failed to initialize PostgreSQL with `No space left on device`; the resulting connection failure prevents tests from running and produces a misleading 0% coverage report.

Only `lint_and_format` updates the shared pnpm cache; other jobs read it. Coverage keeps the existing maximum of two job retries and the global 70% thresholds.

## Frontend

Feature tests live with the feature:

```text
features/sensors/tests/
features/alerts/tests/
```

Shared RTL/MSW setup:

```text
apps/web/src/test/
```

## E2E

```text
e2e/tests/
```

Use Playwright for real MapLibre behavior.

## Commands

```bash
pnpm test
pnpm test:integration
pnpm test:coverage
pnpm check:fast
pnpm check
```
