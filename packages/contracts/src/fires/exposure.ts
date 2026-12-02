import { z } from 'zod';

export const SensorFireExposureSchema = z.object({
  sensorId: z.uuid(),
  /** Metres from the sensor to the nearest burning cell edge; 0 inside a burning cell. */
  distanceMetres: z.number().min(0),
  /**
   * Burning cells weighted by distance, each counting half as much every 75 m: about how
   * many burning cells the sensor "sees". It grows with the size of the fire.
   */
  weightedBurningCells: z.number().min(0),
});
export type SensorFireExposure = z.infer<typeof SensorFireExposureSchema>;

/** Lists every sensor while a cell in the confirmed active simulation burns; empty otherwise. */
export const FireExposureResponseSchema = z.object({
  sensors: z.array(SensorFireExposureSchema),
});
export type FireExposureResponse = z.infer<typeof FireExposureResponseSchema>;
