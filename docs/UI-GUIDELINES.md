# UI guidelines

Rules for the web interface, learned during the UI redesign (#98). Read with [`AGENTS.md`](../AGENTS.md) (§11–15, §65–66) before changing the UI. What the interface does today: [Architecture — Web interface](ARCHITECTURE.md#web-interface).

## Product stance

- Expert monitoring tool: dense, calm, technical. Branding stays small (logo + `SPYRO` in the top bar).
- The map is the page. Everything else is a panel, a bar or a floating control around it.

## Layout

- Full height, **no page scroll** (`h-dvh overflow-hidden`). Only panels scroll, each section on its own.
- The map fills the window. The top bar and the side panel **float over it** (solid `bg-card`, border, 4 px radius) with an 8 px gap that shows the map behind; clicks in the gaps reach the map. The empty area they leave is the **visible map area**: `SensorMap` measures it (`viewportRef`) and publishes it as `--map-inset-*` CSS variables and as the camera padding.
- Top bar (40 px): area · clock · weather chip · labelled system status chip (`ONLINE` / `CHECKING` / `API OFFLINE` / `DB DISCONNECTED`, never a bare dot) · **Call** · theme switch. No duplicated counters (the Alerts tab shows the alert count; the browser tab title too).
- One left side panel with tabs (**Alerts**, **Sensors**). Never open a second panel: it halves the map on a laptop.
- Panel tabs are **stacked**: list on top, selected item's details below, draggable divider. Width and divider position are user-resizable and remembered; selecting something never changes them.
- **One details view per object.** Alerts are shown on their sensor's details (pinned at the top), not in a separate view that repeats sensor data.
- Overlays on the map stay in the visible map area (`MAP_VISIBLE_AREA`; MapLibre control corners follow the same variables): controls top-right, **Layers** panel top-left (map style, layer toggles and each layer's key, never called a legend since it also holds actions; open, it grows downward and scrolls), simulation stop action and messages top-centre, simulation status and launcher bottom-left (launcher centred while results are displayed), alert notifications bottom-right (at most 3 plus a summary) with **Clear all** on top of them while the stack is open. They must not collide.
- **Floating panels** (the dialer): solid `bg-card` with a border, non-modal (`aria-modal="false"`, no backdrop or focus trap) so the map and panels stay usable. Dragged by the header (grip icon, "drag to move"), kept inside the window, position remembered in `usePreferencesStore`; open/closed is session state in `useAppStore`. Opens centred until moved. Each call state has its own view (icon, title, number, actions); a failed call uses the `destructive` colour, never a severity colour. Texts wrap rather than truncate.

## Map behaviour

- Frame the monitored area **once** on load, inside the visible map area. Resizes (window, panel, menus) keep the operator's pan and zoom: widening the panel slides it over the map without moving what is on screen.
- The zone outline follows the complete persisted simulation grid, including water. Load its static GeoJSON once through Query; outline refreshes never reframe the map. Ignition selection uses those same grid cells, without an additional GPS rectangle.
- **Selection never moves the map.** Only explicit actions do: **Locate on map** (centre, zoom to street level, never zoom out, pulse the marker) and **Recentre**. Alert opening centring on its sensor is a US-10 exception.
- Hovering a list row highlights its marker; it does not move the map.
- Map tooltips are **read-only previews** that close as soon as the pointer leaves the marker (a neighbouring sensor must stay reachable). Actions live in the details panel.
- MapLibre gotchas: `maplibre-gl.css` loads after `index.css` and forces `position: relative` on the map container (fill it through a wrapper); control overrides must be unlayered and scoped under `.maplibregl-map`. Resize with `resize()` + `redraw()` and `trackResize: false` to avoid flicker. Camera padding (`setPadding`/`jumpTo`) is added to `fitBounds` padding and kept by `easeTo`, so centring targets the visible area; `jumpTo` stops a running animation, so change padding only when the inset changes.

## Visual language

- **One font**: Geist Mono, everywhere. Short uppercase labels (`TEMP`, `RH`, `PM2.5`), values in normal case; `tabular-nums` for live numbers.
- Flat and sharp: 1 px borders, 4 px radius, no heavy shadows, no blur, no retro gimmicks.
- Dark theme by default with a switch; every colour is a token in `index.css` defined for both themes. Neutral greys (charcoal, not navy).
- **Colour meanings are reserved**:
  - yellow / orange / red → alert severity (info / warning / critical) and fire;
  - violet → anything simulated;
  - cyan (`primary`) → selection, focus, primary action;
  - charts use `--chart-*` tokens, never severity colours.
- Never colour alone: pair it with text, a tag or an icon. A neutral note uses a neutral mark (not a warning triangle).
- Anything floating over the map is solid (`bg-card`, border), never the translucent outline style.
- The basemap is data, not chrome: keep it readable (vegetation, water, roads) in both themes; never darken it to match the UI.
- Check contrast against every basemap (Topo, Streets, Satellite), not only against the UI background. Markers use a fill per state (green normal, grey inactive, severity colours) plus a white edge and a thin dark halo.
- Polled data re-renders often: memoize per-item map markers and charts so only what changed is rendered again.

## Content

- Nothing wraps into overlaps or overflows its box. Long values (coordinates, IDs) are cut with an ellipsis (`truncate` + `min-w-0`) and keep the full value in `title`.
- Size containers to their content when possible (`w-max max-w-full`), not to arbitrary widths.
- Every legend colour shows its count; counts add up to the total.
- Lists have a stable, explained order. Filters and sort choices are visible and remembered.
- Keep existing texts, states and error messages when moving a feature; list them before moving it and check each one has a new home.
- A label must never contradict the data (e.g. an inactive sensor still reports telemetry, so show it greyed, not "No telemetry").

## Interaction

- Destructive or rare actions go behind a `⋯` menu and keep their confirmation dialog. Common recovery actions (e.g. **Activate**) are visible where they are needed.
- Icon-only buttons have an `aria-label` and a tooltip.
- Resizers are keyboard-accessible (`role="separator"`, arrows, Home/End) and reset on double-click.
- Nothing is selected by default; the operator picks. Closing something must stay closed (avoid remounting stateful sections when layout changes).
- Charts: one chart at a time with compact tabs (short visible label, full accessible name). Keep the history request at the API default (1000 points): fewer points makes buckets longer than the 5-minute gap rule, and continuous data would show as holes.
- Holes in a chart are deliberate: they show missing data (a possible sensor problem). Never connect them, and never create fake ones.
- Motion only for state changes, and always behind `prefers-reduced-motion`.

## State

- Server data: TanStack Query only. Session UI state (selection, hover, focus requests): `useAppStore`. **Per-browser preferences** (theme, panel width and tab, list height, filters, sort, layers, history period, dialer position, Layers panel open): `usePreferencesStore`, persisted in `localStorage`, validated with Zod on load, falling back per field, and resettable from the status popover.
- Selection and server-derived state are never persisted.

## Working on the UI

- One small change at a time, checked in the running app, then committed.
- Each change updates its tests and the docs that describe the behaviour (`ARCHITECTURE.md`, fire docs, `LOCAL_DEVELOPMENT.md`, this file).
- Verify with `pnpm typecheck` (it type-checks the web app's real configs) and `pnpm --filter @spyro/web build` before calling a UI change done.
- Test gotchas: jsdom drops CSS `min()`/`calc()` values; contract fixtures need RFC-valid UUIDs (Zod 4 checks the variant); open dialogs hide the rest of the page from role queries (`hidden: true`); `findBy*` polls with real timers, so enable fake timers after it.
