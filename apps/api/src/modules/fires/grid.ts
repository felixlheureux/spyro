import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { GeoPolygonSchema } from '@spyro/contracts';

// Geographic inputs use longitude/latitude; the database stores cells in UTM 18N.
export const FireGridGenerationSchema = z.object({
  gridId: z.string().trim().min(1),
  cellSizeMetres: z.number().int().positive(),
  boundary: GeoPolygonSchema,
  waterAreas: z.array(GeoPolygonSchema),
  waterCoverage: GeoPolygonSchema.optional(),
});

const FeatureSchema = z.object({ type: z.literal('Feature'), geometry: z.unknown().nonoptional() });
const WaterDatasetSchema = z.object({
  type: z.literal('FeatureCollection'),
  metadata: z.object({ coverage: z.unknown().nonoptional() }),
  features: z.array(FeatureSchema).min(1),
});

export async function loadFireGridConfiguration(cellSizeMetres = 50) {
  const fixtures = new URL('../../../../../data/fixtures/', import.meta.url);
  const area = FeatureSchema.parse(
    JSON.parse(await readFile(new URL('monitored-area.json', fixtures), 'utf8')),
  );
  const water = WaterDatasetSchema.parse(
    JSON.parse(await readFile(new URL('fire-simulation/water-areas.json', fixtures), 'utf8')),
  );

  // Keep the OSM classification separate from grids already referenced by history.
  return {
    gridId: `mt-utm18-${cellSizeMetres}m-osm-v1`,
    cellSizeMetres,
    boundary: area.geometry,
    waterAreas: water.features.map((feature) => feature.geometry),
    waterCoverage: water.metadata.coverage,
  };
}
