# Data Directory

Offline GIS fixtures and deterministic examples for Spyro:

- [Monitored area](fixtures/monitored-area.json): the existing geographic boundary.
- [Fire water areas](fixtures/fire-simulation/water-areas.json): local OpenStreetMap water polygons dedicated to the fire grid.
- `fixtures/sensor-placement/`: unchanged water/road fixtures used by the sensor seed.
- [Fire scenario](fixtures/fire-simulation/README.md): synthetic contract examples, not the real grid.
- `raw/`: ignored source downloads and temporary preparation artifacts.

## Local fire-grid generation

`pnpm db:seed:grid` generates the grid directly in PostGIS from the monitored area and local water polygons. The default cell size is 50 m; see [grid generation](../docs/FIRE-GRID-IMPORT.md) for commands and conventions.

Generation, tests and the future runner do not call public GIS services. No precalculated land-cover grid or remote coordinate-conversion service is required.

The water fixture metadata records attribution, license, extraction date, source URLs, query bounds, geographic coverage, preprocessing and any repairs. `metadata.coverage` must cover the original monitored area and all grid-cell centres, including completed border positions; generation rejects insufficient coverage. OSM data is attributed to [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under [ODbL](https://opendatacommons.org/licenses/odbl/).

## Updating the water fixture manually

The committed fixture was prepared from an official OSM API extract over a buffered area, completed with full water relations. Acquisition is a separate manual operation, not a seed or runtime step.

For a future refresh, [Overpass Turbo](https://overpass-turbo.eu/) can acquire water features and their complete members. Example query over the same buffered area; bbox order is south, west, north, east:

```text
[out:json][timeout:60];
(
  way["natural"="water"](46.17,-74.54,46.23,-74.46);
  relation["natural"="water"](46.17,-74.54,46.23,-74.46);
  way["waterway"="riverbank"](46.17,-74.54,46.23,-74.46);
  relation["waterway"="riverbank"](46.17,-74.54,46.23,-74.46);
  way["landuse"="reservoir"](46.17,-74.54,46.23,-74.46);
  relation["landuse"="reservoir"](46.17,-74.54,46.23,-74.46);
);
(._; >;);
out body;
```

- Export complete GeoJSON, including multipolygon members outside the bbox. Check large water bodies enclosing the area and incomplete relations.
- Keep water surfaces only; avoid duplicating relation outer ways as independent polygons that would fill island holes.
- Preserve holes when normalizing MultiPolygons into Polygon parts. Validate in PostGIS and clip to buffered coverage (current bounds: −74.531 to −74.469 longitude, 46.179 to 46.221 latitude), so border-cell centres outside the original GPS rectangle are covered. Record any repair explicitly in `metadata.repairs`.
- The November 26 extension reused the November 11 raw extract: existing clipped polygons were preserved, and `ST_Difference` added only water outside their original coverage. All 8,256 existing cell classifications were checked unchanged before extending the grid.
- Keep raw downloads ignored. Commit the small normalized fixture with source IDs/versions, license, coverage and preparation metadata; verify the resulting geometries and coverage.
- Keep this fire fixture separate from sensor-placement data. Use a new grid version if the water classification changes; never rewrite cells referenced by existing combustions.

The current preparation used a temporary converter only; no acquisition script or conversion dependency is required by the application. Centre-based classification remains an approximation: missing or narrow mapped water may not block a simulated fire.
