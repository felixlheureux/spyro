# Sensor seed and geographic placement

This guide explains how development sensors are generated, how the GeoJSON files keep them out of water and away from roads, and how the related files fit together.

## Overview

```text
data/fixtures/sensor-placement/water-areas.json ───────┐
                                                       ├─> land-placement.ts ──> seed.ts ──> sensors + telemetry
data/fixtures/sensor-placement/transport-routes.json ──┘

```

Tests verify the geographic placement of sensors.

| File                                                                                                                                                              | Role                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| [`apps/api/src/platform/database/seed.ts`](../apps/api/src/platform/database/seed.ts)                                                                             | Orchestrates the seed: clears previous data, generates sensors, inserts them, and creates initial telemetry. |
| [`apps/api/src/platform/seed-data/sensor-placement/land-placement.ts`](../apps/api/src/platform/seed-data/sensor-placement/land-placement.ts)                     | Loads the GeoJSON, checks locations, and generates deterministic coordinates.                                |
| [`data/fixtures/sensor-placement/water-areas.json`](../data/fixtures/sensor-placement/water-areas.json)                                                           | Water areas and shorelines to avoid.                                                                         |
| [`data/fixtures/sensor-placement/transport-routes.json`](../data/fixtures/sensor-placement/transport-routes.json)                                                 | Mapped roads that no sensor may be placed near.                                                              |
| [`apps/api/src/platform/seed-data/sensor-placement/land-placement.unit.test.ts`](../apps/api/src/platform/seed-data/sensor-placement/land-placement.unit.test.ts) | Checks that points on water or roads are rejected and that locations are generated.                          |

## The JSON files

Both geographic files are **GeoJSON `FeatureCollection`s**. They contain a `features` array where each element describes a geometry and its properties. Coordinates are ordered as:

```text
[longitude, latitude]
```

They use WGS 84 (EPSG:4326). **WGS 84** is the geodetic reference system used by GPS, among others. **EPSG:4326** is the standard code that identifies this system in mapping software. In this system, positions are expressed in degrees of longitude and latitude, not in meters. For example, `[-74.4883543, 46.1961309]` means a longitude of `-74.4883543°` and a latitude of `46.1961309°`, in the Mont-Tremblant area.

The code imports these files from `data/fixtures/sensor-placement/` when the `land-placement.ts` module loads: no request is made to OpenStreetMap during the seed.

### Detailed GeoJSON structure

Both files share this general structure:

```json
{
  "type": "FeatureCollection",
  "metadata": {
    "source": "OpenStreetMap contributors"
  },
  "features": [
    {
      "type": "Feature",
      "properties": {},
      "geometry": {
        "type": "Polygon",
        "coordinates": []
      }
    }
  ]
}
```

- `type: "FeatureCollection"` means the file contains a collection of geographic features.
- `metadata` is project-specific documentation. It gives the source, license, and extraction parameters. It is not used to compute placement distances.
- `features` is the list of geographic objects. Each element is a `Feature`.
- `properties` holds descriptive information about an object, such as its name or OpenStreetMap ID. The placement filter does not use these properties.
- `geometry` holds the shape type and its coordinates. This is the part the filter uses.

In `water-areas.json`, every `geometry.type` is `Polygon`. A polygon's coordinates are organized in rings: the first ring describes the outer boundary, and any following rings describe excluded inner areas (holes). Each ring is a list of `[longitude, latitude]` positions; normally its last point repeats the first to close the boundary.

Simplified example:

```json
{
  "type": "Feature",
  "properties": {
    "name": "Lac aux Ours"
  },
  "geometry": {
    "type": "Polygon",
    "coordinates": [
      [
        [-74.4883543, 46.1961309],
        [-74.4886661, 46.1961564],
        [-74.4883543, 46.1961309]
      ]
    ]
  }
}
```

In `transport-routes.json`, every `geometry.type` is `LineString`. Its coordinates form an ordered list of positions: each pair of consecutive positions creates a road segment. Unlike a polygon, a line does not need to return to its starting point.

Simplified example:

```json
{
  "type": "Feature",
  "properties": {
    "name": "Chemin du Refuge",
    "highway": "residential"
  },
  "geometry": {
    "type": "LineString",
    "coordinates": [
      [-74.4817211, 46.2054237],
      [-74.4817395, 46.2053212],
      [-74.4817309, 46.2052645]
    ]
  }
}
```

The current code expects `Polygon` water geometries and `LineString` roads. If the data is replaced with other types, such as `MultiPolygon` or `MultiLineString`, the reading code and tests must be updated at the same time.

### `water-areas.json`

The metadata in [this file](../data/fixtures/sensor-placement/water-areas.json) gives the source, license, extraction URL, and outline simplification. The source is OpenStreetMap: see the file's metadata and the [OpenStreetMap copyright page](https://www.openstreetmap.org/copyright) for attribution and licensing.

### `transport-routes.json`

The metadata in [this file](../data/fixtures/sensor-placement/transport-routes.json) documents the source and the road classes excluded from the extraction. The filter can only avoid roads present in this file; a road missing from the data will not be detected.

## Location checks

In `land-placement.ts`, the `isSafeSensorLocation` function rejects a point if it:

1. lies inside a water polygon;
2. lies within **25 m** of a water polygon ring;
3. lies within **15 m** of a road in the GeoJSON.

Whether a point is inside a ring is determined with a ray-casting check. To measure distances, each boundary or road segment is projected locally into meters, accounting for latitude. A point is accepted only if it satisfies every constraint.

The margins are defined in `land-placement.ts`:

```ts
const WATER_EDGE_CLEARANCE_METERS = 25;
const ROAD_CLEARANCE_METERS = 15;
```

This check relies only on the provided geometries. It does not check elevation, land ownership, real accessibility, or roads and water bodies missing from the GeoJSON. Results therefore depend on the accuracy and coverage of the local data.

## Deterministic generation

A **seed** is the initial value given to a pseudo-random generator. A generator like `pseudoRandom` does not pick a truly unpredictable value on each call: it computes a sequence of numbers from its current state. The seed sets that initial state.

In `seed.ts`, the generator is initialized with `pseudoRandom(42)`. The value `42` has no particular geographic or mathematical meaning for this project: it is a constant chosen to always produce the same sequence. It is a common example value in programming culture, but is not necessarily better than any other seed.

The benefit is **reproducibility**: with the same seed and the same order of generator calls, the seed script produces the same coordinates, statuses, and telemetry values. This makes testing, comparing results, and debugging easier. A different seed would usually produce a different fleet while following the same placement rules.

The seed script shares a single generator across placement, statuses, and telemetry. As a result, changing the number of sensors or how random numbers are consumed can also change the values generated afterwards. The seed does not make data secret or secure: this generator only produces reproducible development data.

The `generateSensorLocations` function places sensors over the whole monitored area, inset about 150 m from its edge, with coordinates rounded to six decimal places:

```text
Longitude: -74.528 to -74.472
Latitude:   46.1815 to 46.2185
```

To spread the fleet evenly instead of clustering, the area is split into a grid of about 1.3 cells per sensor (roughly square in meters). The cells are visited in a shuffled order and each receives at most one sensor, at a random location in the cell. Each candidate is checked by `isSafeSensorLocation`; a cell gives up after 50 rejected draws (for example when it is mostly lake). If lakes leave the fleet short, the remaining sensors are drawn anywhere in the area, at most **1,000 times per sensor**. If it still cannot place the requested number, it throws an error rather than creating non-compliant locations.

Water is checked against both `sensor-placement/water-areas.json` and the fire grid's `fire-simulation/water-areas.json`, which is clipped to the whole monitored area. Roads come from `transport-routes.json`, extracted for the central area only: in the outer ring, the 15 m road clearance applies only to the roads that extract contains.

With the same seed, bounds, GeoJSON, and number of sensors, the generated locations are reproducible. Changing the geographic data may change which candidates are accepted and therefore the following locations.

## Sensors and initial telemetry

The seed currently creates **100 active sensors**, named `SN-TREMBLANT-001` to `SN-TREMBLANT-100`. It does not set `disabled_at`; the sensors stay active (`disabled_at = NULL`).

One initial telemetry reading is created per sensor. It contains the current observation time and base values generated in the ranges below:

| Measurement    | Range         |
| -------------- | ------------- |
| Temperature    | 20 to 24 °C   |
| Humidity       | 40 to 50 %    |
| Wind speed     | 12 to 18 km/h |
| Wind direction | 0 to 359°     |
| Smoke          | 0 to 0.050    |
| Battery        | 90 to 99 %    |

The seed is not the anomaly detection mechanism: it provides the sensors and starting readings. In development, the IoT worker then produces the readings sent to the API; detection and alert creation belong to the application's telemetry flow.

## Running and testing

Normal `pnpm dev` startup calls `pnpm db:prepare`: the sensor seed runs only if the sensor table is empty, inside a transaction serialized with other seed calls. Existing fleets, including partial ones, keep their IDs, disabled states, telemetry and alerts. Grid preparation is separate and idempotent. The explicit reset command below retains its existing behaviour.

To run the seed:

```bash
pnpm db:seed
```

`pnpm db:seed` is enough to recreate the sensor fleet and its initial telemetry in an already migrated database. The seed first deletes the records in the `telemetry` and `sensors` tables, then recreates them; other tables are not reset by this command. Run it against the appropriate development database.

### Unit tests

To run the seed unit tests:

```bash
pnpm --filter @spyro/api exec vitest run src/platform/seed-data/sensor-placement/land-placement.unit.test.ts
```

- `land-placement.unit.test.ts` checks that locations on water or roads are rejected, and that valid, reproducible locations are generated within the defined area.
