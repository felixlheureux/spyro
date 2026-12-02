import { z } from 'zod';

// Only the variations that signal a fire are monitored.
export const AlertTypeSchema = z.enum(['temperature_rise', 'humidity_drop', 'smoke_high']);
export type AlertType = z.infer<typeof AlertTypeSchema>;

export const AlertSeveritySchema = z.enum(['info', 'warning', 'critical']);
export type AlertSeverity = z.infer<typeof AlertSeveritySchema>;

export const AlertStatusSchema = z.enum(['active', 'acknowledged', 'resolved']);
export type AlertStatus = z.infer<typeof AlertStatusSchema>;

// An alert concerns a single sensor and a single type. The text shown to the
// operator is built in the web from the type and the values.
export const AlertSchema = z.object({
  id: z.uuid(),
  sensorId: z.uuid(),
  type: AlertTypeSchema,
  severity: AlertSeveritySchema,
  status: AlertStatusSchema,
  // Measurement and 5-minute average when the current severity was reached.
  // They are stored because the average then changes every second.
  measuredValue: z.number(),
  // null without a reliable average: smoke (absolute level) or an absolute threshold reached without history.
  referenceValue: z.number().nullable(),
  firstDetectedAt: z.iso.datetime(),
  lastDetectedAt: z.iso.datetime(),
  acknowledgedAt: z.iso.datetime().nullable(),
  resolvedAt: z.iso.datetime().nullable(),
});
export type Alert = z.infer<typeof AlertSchema>;

// Alerts the operator saw, listed explicitly so that an alert detected afterwards is never
// acknowledged or resolved unseen. Unknown alerts, or alerts already past the change, are ignored.
export const AlertSelectionSchema = z.object({
  alertIds: z.array(z.uuid()).min(1).max(500),
});
export type AlertSelection = z.infer<typeof AlertSelectionSchema>;

export const AlertSelectionResultSchema = z.object({
  updatedCount: z.number().int().nonnegative(),
});
export type AlertSelectionResult = z.infer<typeof AlertSelectionResultSchema>;
