# ADR 0001 — Alert detection and delivery

## Decision

- Detect anomalies in the API on each telemetry batch by comparing every active sensor with **its own average of the previous 5 minutes**, as **gaps in physical units** (°C, humidity points). Smoke uses absolute levels only; temperature above 45 °C is critical on its own.
- **`critical` needs corroboration**: a single signal stops at `warning`; two signals at `warning` or above on the same reading (or more than 45 °C) are critical.
- Store **one alert per sensor and type**; continuing or worsening anomalies update it.
- Deliver alerts to the web by **HTTP polling every second** (`GET /api/alerts`), not SSE.

## Why

- **Self-baseline** — a sensor compared with itself ignores slow daily changes (sun, night) and catches the fast rise of a fire. It works the same for real sensors and needs no knowledge of neighbouring sensors or expected weather. Comparing with other sensors would raise false alerts for a sensor that is permanently warmer (sun, bias).
- **Physical gaps, not percentages** — a percentage of °C or of % RH has no physical meaning: 30 % was +3.9 °C on a cool morning but +7.2 °C in the afternoon, and −6 points at 20 % RH was already critical. Fixed gaps (+3 / +6 / +10 °C, −10 / −15 / −20 points) mean the same thing at any hour and stay far above sensor noise (SHT31: ±0.2 °C, ±2 % RH).
- **Corroboration for `critical`** — one signal alone can be a glitch, sun on the enclosure, a dry day or regional haze; a fire raises heat, dryness and smoke together. Critical therefore means a fire signature, so it is not trivialized. Absolute humidity below 10 % was dropped: dryness alone is not a fire.
- **No persistence delay** — waiting for a condition to hold for e.g. 30 s would miss heat: a fast front heats a sensor for only ~10–15 s. Corroboration already stops a single glitch from reaching critical.
- **One alert per sensor and type** — avoids one alert per second, keeps the table simple (no join table) and lets the database guarantee uniqueness. The web lists them separately; grouping them by sensor is deferred.
- **Polling** — the rest of the web already polls (sensor details 1 s, weather 30 s; fire snapshots are planned the same way). Alerts are rare and small; one request per second is cheap, needs no persistent connection or reconnection logic, and keeps the last list during an interruption.

## Tradeoff

- A steady slow rise is only caught by the absolute thresholds.
- After 5 minutes at a new level, the average catches up and the variation returns to 0 %; the alert stays open with the values of its last escalation.
- A notification can be up to 1 s late. SSE remains possible if latency becomes a requirement.
- Nearby sensors are not merged into one alert.
- Dense smoke far from the fire stays `warning` until heat or dryness confirms it at a sensor.
