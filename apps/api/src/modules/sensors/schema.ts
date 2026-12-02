import {
  doublePrecision,
  geometry,
  index,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const sensors = pgTable(
  'sensors',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: varchar('code', { length: 64 }).notNull().unique(),
    location: geometry('location', { type: 'point', mode: 'tuple', srid: 4326 }).notNull(),
    disabledAt: timestamp('disabled_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('sensors_location_idx').using('gist', table.location)],
);

export const telemetry = pgTable(
  'telemetry',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sensorId: uuid('sensor_id')
      .notNull()
      .references(() => sensors.id, { onDelete: 'cascade' }),
    observedAt: timestamp('observed_at', { withTimezone: true }).notNull(),
    temperature: doublePrecision('temperature'),
    humidity: doublePrecision('humidity'),
    windSpeed: doublePrecision('wind_speed'),
    windDirection: doublePrecision('wind_direction'),
    smoke: doublePrecision('smoke'),
    battery: doublePrecision('battery').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('telemetry_sensor_observed_idx').on(table.sensorId, table.observedAt),
    index('telemetry_observed_at_idx').on(table.observedAt),
  ],
);

export type SensorRecord = typeof sensors.$inferSelect;
export type TelemetryRecord = typeof telemetry.$inferSelect;
