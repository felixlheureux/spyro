import { and, desc, eq, gte, isNotNull, lt, lte, sql } from 'drizzle-orm';
import type { TelemetryReadingItem } from '@spyro/contracts';
import { db } from '../../platform/database/index.js';
import { sensors, telemetry, type SensorRecord, type TelemetryRecord } from './schema.js';

export async function findAllSensors(): Promise<SensorRecord[]> {
  return db.select().from(sensors);
}

export async function findSensorById(id: string): Promise<SensorRecord | undefined> {
  const [sensor] = await db.select().from(sensors).where(eq(sensors.id, id));
  return sensor;
}

export async function findDisabledSensorIds(): Promise<Set<string>> {
  const rows = await db
    .select({ id: sensors.id })
    .from(sensors)
    .where(isNotNull(sensors.disabledAt));
  return new Set(rows.map((row) => row.id));
}

// null reactivates the sensor.
export async function setSensorDisabledAt(
  id: string,
  disabledAt: Date | null,
): Promise<SensorRecord | undefined> {
  const [sensor] = await db
    .update(sensors)
    .set({ disabledAt, updatedAt: new Date() })
    .where(eq(sensors.id, id))
    .returning();
  return sensor;
}

export async function findLatestTelemetry(sensorId: string): Promise<TelemetryRecord | undefined> {
  const [reading] = await db
    .select()
    .from(telemetry)
    .where(eq(telemetry.sensorId, sensorId))
    .orderBy(desc(telemetry.observedAt))
    .limit(1);
  return reading;
}

export type TelemetryBucket = {
  observedAt: Date;
  readings: number;
  temperature: number | null;
  humidity: number | null;
  windSpeed: number | null;
  windDirection: number | null;
  smoke: number | null;
  battery: number;
};

// Averages readings per fixed time bucket. Buckets are aligned to the epoch, not to
// the request time, so a past bucket keeps the same average on every refresh and only
// the newest one changes. The bucket size is inlined so the SELECT and GROUP BY match.
export async function findTelemetryAverages(
  sensorId: string,
  from: Date,
  to: Date,
  bucketSeconds: number,
): Promise<TelemetryBucket[]> {
  const bucket = sql`date_bin(make_interval(secs => ${sql.raw(String(bucketSeconds))}), ${telemetry.observedAt}, timestamptz '1970-01-01T00:00:00Z')`;

  return db
    .select({
      observedAt: bucket.mapWith(telemetry.observedAt),
      readings: sql<number>`count(*)::int`,
      temperature: sql<number | null>`avg(${telemetry.temperature})`,
      humidity: sql<number | null>`avg(${telemetry.humidity})`,
      windSpeed: sql<number | null>`avg(${telemetry.windSpeed})`,
      // Circular mean: an arithmetic mean of 350° and 10° would point south.
      windDirection: sql<
        number | null
      >`atan2d(avg(sind(${telemetry.windDirection})), avg(cosd(${telemetry.windDirection})))`,
      smoke: sql<number | null>`avg(${telemetry.smoke})`,
      battery: sql<number>`avg(${telemetry.battery})`,
    })
    .from(telemetry)
    .where(
      and(
        eq(telemetry.sensorId, sensorId),
        gte(telemetry.observedAt, from),
        lte(telemetry.observedAt, to),
      ),
    )
    .groupBy(bucket)
    .orderBy(bucket);
}

export type RecentAverage = {
  sensorId: string;
  temperature: number | null;
  temperatureReadings: number;
  humidity: number | null;
  humidityReadings: number;
};

// Average per sensor over [since, until[; AVG and COUNT(column) ignore null measurements.
export async function findRecentAverages(since: Date, until: Date): Promise<RecentAverage[]> {
  return db
    .select({
      sensorId: telemetry.sensorId,
      temperature: sql<number | null>`avg(${telemetry.temperature})`,
      temperatureReadings: sql<number>`count(${telemetry.temperature})::int`,
      humidity: sql<number | null>`avg(${telemetry.humidity})`,
      humidityReadings: sql<number>`count(${telemetry.humidity})::int`,
    })
    .from(telemetry)
    .where(and(gte(telemetry.observedAt, since), lt(telemetry.observedAt, until)))
    .groupBy(telemetry.sensorId);
}

export async function insertTelemetry(readings: TelemetryReadingItem[]): Promise<void> {
  await db.insert(telemetry).values(
    readings.map((reading) => ({
      sensorId: reading.sensorId,
      observedAt: new Date(reading.observedAt),
      temperature: reading.temperature,
      humidity: reading.humidity,
      windSpeed: reading.windSpeed,
      windDirection: reading.windDirection,
      smoke: reading.smoke,
      battery: reading.battery,
    })),
  );
}
