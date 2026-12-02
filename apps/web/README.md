# Web

Spyro web interface: React 19, TypeScript, Vite, TanStack Query, Tailwind CSS, shadcn/ui and MapLibre GL.

## Run

From the repository root:

```bash
pnpm dev       # whole stack
pnpm dev:web   # frontend only
```

The frontend runs on <http://localhost:3000>. Vite proxies `/api` to the API on port 8080.

## Layout

```text
src/
├── api/         HTTP client and query definitions (types from @spyro/contracts)
├── components/
│   ├── dashboard/   Dashboard header and cards
│   └── ui/          shadcn/ui components (generated, add with `pnpm ui:add`)
├── config/      Static configuration
├── features/
│   ├── alerts/      Alert notifications, alerts menu and severity helpers
│   ├── sensors/     Map, fleet, sensor details and telemetry history
│   └── weather/     Current regional weather card
├── lib/         Shared helpers
├── store/       Zustand store (shared UI state)
└── test/        Shared test setup (React Testing Library)
```

Feature tests live in each feature's `tests/` folder.

## Commands

```bash
pnpm --filter @spyro/web test    # tests
pnpm --filter @spyro/web lint    # ESLint
pnpm --filter @spyro/web build   # type check + production build
```

See [`docs/DEVELOPMENT.md`](../../docs/DEVELOPMENT.md) for frontend state conventions and [`AGENTS.md`](../../AGENTS.md) for engineering rules.
