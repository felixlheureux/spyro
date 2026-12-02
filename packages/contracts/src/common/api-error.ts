import { z } from 'zod';

export const ApiErrorCodeSchema = z.enum([
  'VALIDATION_ERROR',
  'SENSOR_NOT_FOUND',
  'TELEMETRY_NOT_FOUND',
  'SIMULATION_NOT_FOUND',
  'ALERT_NOT_FOUND',
  'INVALID_IGNITION_LOCATION',
  'FIRE_WEATHER_UNAVAILABLE',
  'CONFLICT',
  'TELEPHONY_NOT_CONFIGURED',
  'INTERNAL_ERROR',
]);

export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const ApiErrorSchema = z.object({
  code: ApiErrorCodeSchema,
  message: z.string(),
  requestId: z.string().optional(),
  details: z.unknown().optional(),
});

export type ApiError = z.infer<typeof ApiErrorSchema>;

export const ApiErrorResponseSchema = z.object({
  error: ApiErrorSchema,
});

export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;
