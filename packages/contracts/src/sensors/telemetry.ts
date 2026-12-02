import { z } from 'zod';

export const TelemetryReadingItemSchema = z.object({
  sensorId: z.uuid(),
  observedAt: z.iso.datetime(),
  temperature: z.number().nullable(),
  humidity: z.number().min(0).max(100).nullable(),
  windSpeed: z.number().min(0).nullable(),
  windDirection: z.number().min(0).max(360).nullable(),
  /** PM2.5 concentration in µg/m³. */
  smoke: z.number().min(0).nullable(),
  battery: z.number().min(0).max(100),
});
export type TelemetryReadingItem = z.infer<typeof TelemetryReadingItemSchema>;

export const TelemetryReadingSchema = TelemetryReadingItemSchema.extend({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
});
export type TelemetryReading = z.infer<typeof TelemetryReadingSchema>;

export const TelemetryBatchRequestSchema = z.object({
  items: z.array(TelemetryReadingItemSchema).min(1).max(500),
});
export type TelemetryBatchRequest = z.infer<typeof TelemetryBatchRequestSchema>;

export const TelemetryBatchResponseSchema = z.object({
  processedCount: z.number().int().nonnegative(),
  ingestedAt: z.iso.datetime(),
});
export type TelemetryBatchResponse = z.infer<typeof TelemetryBatchResponseSchema>;

export const TelemetryHistoryQuerySchema = z.object({
  hours: z.coerce.number().int().min(1).max(24).default(1),
  maxPoints: z.coerce.number().int().min(1).max(1000).default(1000),
});
export type TelemetryHistoryQuery = z.infer<typeof TelemetryHistoryQuerySchema>;

export const TelemetryHistoryResponseSchema = z.object({
  from: z.iso.datetime(),
  to: z.iso.datetime(),
  /** Readings averaged per fixed time bucket; `observedAt` is the bucket start. */
  items: z.array(TelemetryReadingItemSchema).max(1000),
  totalReadings: z.number().int().nonnegative(),
  downsampled: z.boolean(),
});
export type TelemetryHistoryResponse = z.infer<typeof TelemetryHistoryResponseSchema>;
