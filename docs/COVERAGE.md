# Coverage

Coverage is a **hard CI gate**.

## Requirement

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

The command must exit non-zero if any threshold is below 70%.

## What counts

Include application source:

```text
apps/api/src/**/*.ts
apps/web/src/**/*.{ts,tsx}
apps/iot-worker/src/**/*.ts
apps/fire-runner/src/**/*.ts
packages/contracts/src/**/*.ts
```

Untested source files must still count toward coverage.

Exclude only non-application code such as:

```text
tests/**
**/*.test.*
**/*.spec.*
**/*.d.ts
generated code
migrations
tooling/config files
```

## CI

GitLab CI must run:

```bash
pnpm test:coverage
```

If global coverage is below 70%, the pipeline fails and the MR cannot merge.

Coverage is not a reason to write useless tests or exclude real source files. Follow the testing rules in `AGENTS.md`.
