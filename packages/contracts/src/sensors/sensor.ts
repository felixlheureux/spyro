import { z } from 'zod';
import { GeoPointSchema } from '../common/geo.js';

export { GeoPointSchema, type GeoPoint } from '../common/geo.js';

export const SensorSchema = z.object({
  id: z.uuid(),
  code: z.string().min(1),
  location: GeoPointSchema,
  disabledAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Sensor = z.infer<typeof SensorSchema>;

export const CreateSensorDeploymentSchema = z.object({
  sensorCount: z.number().int().min(1).max(500).default(25),
  seed: z.number().int().default(42),
  intervalMs: z.number().int().min(200).max(60000).default(1000),
});
export type CreateSensorDeployment = z.infer<typeof CreateSensorDeploymentSchema>;
