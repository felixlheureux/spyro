import { sql } from 'drizzle-orm';
import {
  check,
  doublePrecision,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { AlertSeverity, AlertStatus, AlertType } from '@spyro/contracts';
import { sensors } from '../sensors/schema.js';

export const alerts = pgTable(
  'alerts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sensorId: uuid('sensor_id')
      .notNull()
      .references(() => sensors.id, { onDelete: 'cascade' }),
    type: text('type').$type<AlertType>().notNull(),
    severity: text('severity').$type<AlertSeverity>().notNull(),
    status: text('status').$type<AlertStatus>().notNull().default('active'),
    measuredValue: doublePrecision('measured_value').notNull(),
    referenceValue: doublePrecision('reference_value'),
    firstDetectedAt: timestamp('first_detected_at', { withTimezone: true }).notNull(),
    lastDetectedAt: timestamp('last_detected_at', { withTimezone: true }).notNull(),
    acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  },
  (table) => [
    check(
      'alerts_type_valid',
      sql`${table.type} IN ('temperature_rise', 'humidity_drop', 'smoke_high')`,
    ),
    check('alerts_severity_valid', sql`${table.severity} IN ('info', 'warning', 'critical')`),
    check('alerts_status_valid', sql`${table.status} IN ('active', 'acknowledged', 'resolved')`),
    // A single unresolved alert per sensor and type: detection updates the existing
    // alert instead of creating a new one every second.
    uniqueIndex('alerts_sensor_type_unresolved_unique')
      .on(table.sensorId, table.type)
      .where(sql`${table.status} <> 'resolved'`),
  ],
);

export type AlertRecord = typeof alerts.$inferSelect;
