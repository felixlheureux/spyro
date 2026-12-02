import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { AlertSeverity } from '@spyro/contracts';
import { db } from '../../platform/database/index.js';
import { alerts, type AlertRecord } from './schema.js';

type NewAlert = typeof alerts.$inferInsert;

export async function findUnresolvedAlerts(): Promise<AlertRecord[]> {
  return db
    .select()
    .from(alerts)
    .where(ne(alerts.status, 'resolved'))
    .orderBy(desc(alerts.lastDetectedAt));
}

export async function findAlertById(id: string): Promise<AlertRecord | undefined> {
  const [alert] = await db.select().from(alerts).where(eq(alerts.id, id));
  return alert;
}

// Only an active alert changes: a seen alert keeps its acknowledgement time,
// and a resolved alert does not become visible again.
export async function acknowledgeAlert(
  id: string,
  acknowledgedAt: Date,
): Promise<AlertRecord | undefined> {
  const [alert] = await db
    .update(alerts)
    .set({ status: 'acknowledged', acknowledgedAt })
    .where(and(eq(alerts.id, id), eq(alerts.status, 'active')))
    .returning();
  return alert ?? findAlertById(id);
}

// An active or seen alert can be resolved; an already resolved alert keeps its time.
// To require `acknowledged` before resolution, replace `ne(alerts.status, 'resolved')`
// with `eq(alerts.status, 'acknowledged')`, and make the route answer with a `CONFLICT`
// error (409) when a still active alert does not change.
export async function resolveAlert(id: string, resolvedAt: Date): Promise<AlertRecord | undefined> {
  const [alert] = await db
    .update(alerts)
    .set({ status: 'resolved', resolvedAt })
    .where(and(eq(alerts.id, id), ne(alerts.status, 'resolved')))
    .returning();
  return alert ?? findAlertById(id);
}

// One statement each, so the whole selection changes or nothing does.
export async function acknowledgeAlerts(ids: string[], acknowledgedAt: Date): Promise<number> {
  const acknowledged = await db
    .update(alerts)
    .set({ status: 'acknowledged', acknowledgedAt })
    .where(and(inArray(alerts.id, ids), eq(alerts.status, 'active')))
    .returning({ id: alerts.id });
  return acknowledged.length;
}

export async function resolveAlerts(ids: string[], resolvedAt: Date): Promise<number> {
  const resolved = await db
    .update(alerts)
    .set({ status: 'resolved', resolvedAt })
    .where(and(inArray(alerts.id, ids), ne(alerts.status, 'resolved')))
    .returning({ id: alerts.id });
  return resolved.length;
}

export async function findUnresolvedAlertsForSensors(sensorIds: string[]): Promise<AlertRecord[]> {
  return db
    .select()
    .from(alerts)
    .where(and(inArray(alerts.sensorId, sensorIds), ne(alerts.status, 'resolved')));
}

// If another batch has just created the same alert, the unique index prevents a duplicate:
// the insert is skipped and the next batch updates the alert.
export async function insertAlerts(newAlerts: NewAlert[]): Promise<void> {
  await db.insert(alerts).values(newAlerts).onConflictDoNothing();
}

// `greatest`: `lastDetectedAt` never moves back, even when a batch arrives late.
function laterDetection(detectedAt: Date) {
  return sql`greatest(${alerts.lastDetectedAt}, ${detectedAt})`;
}

export async function markAlertsDetected(ids: string[], detectedAt: Date): Promise<void> {
  await db
    .update(alerts)
    .set({ lastDetectedAt: laterDetection(detectedAt) })
    .where(inArray(alerts.id, ids));
}

// An alert whose severity rises becomes active again so that it is notified again.
export async function escalateAlert(
  id: string,
  values: {
    severity: AlertSeverity;
    measuredValue: number;
    referenceValue: number | null;
    detectedAt: Date;
  },
): Promise<void> {
  await db
    .update(alerts)
    .set({
      severity: values.severity,
      measuredValue: values.measuredValue,
      referenceValue: values.referenceValue,
      status: 'active',
      acknowledgedAt: null,
      lastDetectedAt: laterDetection(values.detectedAt),
    })
    .where(eq(alerts.id, id));
}
