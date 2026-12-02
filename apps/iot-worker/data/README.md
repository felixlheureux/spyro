# Worker datasets

- Historical weather is owned by [`@spyro/weather`](../../../packages/weather/data/README.md).
- `sensor-batteries.json`: simulated static initial batteries (60–100 %), matched to API sensors by stable `code`. Battery decay is not implemented.

`src/index.ts` loads the shared weather baseline and reads/validates batteries once at startup. Keep this battery directory beside `src/` or `dist/`.

The worker repeats the historical local-hour profile daily and generates telemetry at the real tick timestamp in UTC. Each sensor gets a stable bias plus deterministic per-second noise from the replay prototype generator, keyed by global seed and sensor code. Humidity and wind speed are bounded; compass interpolation follows the shortest arc.

Each tick also reads `GET /api/fires/exposure`; `src/fire-effect.ts` turns the distance to the nearest burning cell into heat and the weighted burning cells into smoke, plus the derived humidity drop before bias and noise. Readings are capped at the sensor range (125 °C, 1000 µg/m³).

Invalid files stop startup. A missing battery code logs an error and skips the current batch; subsequent ticks retry. No synthetic fallback values are substituted.
