# Historical weather

- `mont-tremblant-2026-09-01.json`: historical hourly weather with simulated `smoke: 0`; 25 observations from September 1 midnight to September 2 midnight, `America/Toronto`.
- `windDirection` is in degrees (direction the wind comes from): ECCC hourly data gives it in tens of degrees, so source values were multiplied by 10 (0 = calm).
- `loadWeatherBaseline()` reads and validates the file once per process at startup; invalid or missing data stops startup.
- Keep `data/` beside `src/` (or `dist/` when compiling this package).
- Interpolation repeats the local-hour profile daily, follows the shortest compass arc and adds no sensor noise.
