# Development

Read [`AGENTS.md`](../AGENTS.md) and [`ARCHITECTURE.md`](ARCHITECTURE.md) before implementing new behavior.

## Backend

```text
modules/   → vertical domain slices
platform/  → shared plumbing
```

Module:

```text
api.ts
schema.ts
database.ts
service.ts   # only if needed
tests/
```

Business logic stays in TypeScript. Postgres owns data/integrity/querying.
See [`DATABASE.md`](DATABASE.md) for migrations, schema design rules, and seed data.

## Frontend state

```text
TanStack Query → server state
TanStack Form  → form state
Zustand        → shared UI state
React state    → local state
```

## Dates

Use `date-fns`. UTC API timestamps; `timestamptz` in Postgres; simulation elapsed time is an explicit duration.

## Daily

```bash
pnpm dev
pnpm check:fast
```

Before substantial review:

```bash
pnpm check
```
