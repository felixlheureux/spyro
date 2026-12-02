import { z } from 'zod';
import { GeoPointSchema } from '../common/geo.js';
import { FireCellIdSchema } from './cell.js';
import { FireSimulationIdSchema } from './combustion.js';
import { FireWeatherSelectionSchema, FireWeatherSnapshotSchema } from './environment.js';

export const FireStartRequestSchema = z
  .object({
    ignitionPoint: GeoPointSchema,
    weather: FireWeatherSnapshotSchema.optional(),
    weatherSelection: FireWeatherSelectionSchema.optional(),
  })
  .superRefine(({ weather, weatherSelection }, context) => {
    if (weather && weatherSelection) {
      context.addIssue({
        code: 'custom',
        path: ['weatherSelection'],
        message: 'Provide either a weather snapshot or a weather selection, not both.',
      });
    }
  });
export type FireStartRequest = z.infer<typeof FireStartRequestSchema>;

export const FireStartResponseSchema = z.object({
  simulationId: FireSimulationIdSchema,
  ignitionCellId: FireCellIdSchema,
  ignitedAt: z.iso.datetime(),
  weather: FireWeatherSnapshotSchema,
});
export type FireStartResponse = z.infer<typeof FireStartResponseSchema>;

export const FireStopResponseSchema = z.object({ simulationId: FireSimulationIdSchema });
export type FireStopResponse = z.infer<typeof FireStopResponseSchema>;

export const FireCurrentResponseSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('idle') }),
  z.object({ status: z.literal('starting') }),
  z.object({ status: z.literal('active'), fire: FireStartResponseSchema }),
]);
export type FireCurrentResponse = z.infer<typeof FireCurrentResponseSchema>;

// Internal API-to-runner command, after spatial validation by the API.
export const FireIgnitionCommandSchema = z.object({
  cellId: FireCellIdSchema,
  weather: FireWeatherSnapshotSchema,
});
export type FireIgnitionCommand = z.infer<typeof FireIgnitionCommandSchema>;
