import { z } from 'zod';
import { GeoPolygonSchema } from './cell.js';

// Each line is a closed exterior ring; separate grid components keep separate outlines.
export const FireGridOutlineGeometrySchema = z.object({
  type: z.literal('MultiLineString'),
  coordinates: GeoPolygonSchema.shape.coordinates,
});
export type FireGridOutlineGeometry = z.infer<typeof FireGridOutlineGeometrySchema>;

export const FireGridOutlineResponseSchema = z.object({
  geometry: FireGridOutlineGeometrySchema.nullable(),
});
export type FireGridOutlineResponse = z.infer<typeof FireGridOutlineResponseSchema>;
