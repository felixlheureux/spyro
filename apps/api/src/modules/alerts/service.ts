import { max, parseISO, subMinutes } from 'date-fns';
import type { AlertSeverity, TelemetryReadingItem } from '@spyro/contracts';
import { findDisabledSensorIds, findRecentAverages } from '../sensors/database.js';
import {
  escalateAlert,
  findUnresolvedAlertsForSensors,
  insertAlerts,
  markAlertsDetected,
} from './database.js';
import { detectAnomalies, REFERENCE_WINDOW_MINUTES, type Anomaly } from './detection.js';

const SEVERITY_RANK: Record<AlertSeverity, number> = { info: 1, warning: 2, critical: 3 };

const alertKey = (sensorId: string, type: string) => `${sensorId}:${type}`;

// A batch can hold several readings of a sensor: for each sensor and type,
// only the most severe anomaly is kept.
function strongestAnomalies(anomalies: Anomaly[]): Anomaly[] {
  const strongest = new Map<string, Anomaly>();
  for (const anomaly of anomalies) {
    const key = alertKey(anomaly.sensorId, anomaly.type);
    const current = strongest.get(key);
    if (!current || SEVERITY_RANK[anomaly.severity] > SEVERITY_RANK[current.severity]) {
      strongest.set(key, anomaly);
    }
  }
  return [...strongest.values()];
}

// Creates, escalates or extends alerts from an already stored telemetry batch.
export async function recordTelemetryAnomalies(readings: TelemetryReadingItem[]): Promise<void> {
  const detectedAt = max(readings.map((reading) => parseISO(reading.observedAt)));
  const disabledSensorIds = await findDisabledSensorIds();
  const activeReadings = readings.filter((reading) => !disabledSensorIds.has(reading.sensorId));
  const averages = await findRecentAverages(
    subMinutes(detectedAt, REFERENCE_WINDOW_MINUTES),
    detectedAt,
  );

  const anomalies = strongestAnomalies(detectAnomalies(activeReadings, averages));
  if (anomalies.length === 0) return;

  const unresolved = await findUnresolvedAlertsForSensors(
    anomalies.map((anomaly) => anomaly.sensorId),
  );
  const unresolvedByKey = new Map(
    unresolved.map((alert) => [alertKey(alert.sensorId, alert.type), alert]),
  );

  const created: Anomaly[] = [];
  const stillDetectedIds: string[] = [];

  for (const anomaly of anomalies) {
    const alert = unresolvedByKey.get(alertKey(anomaly.sensorId, anomaly.type));

    if (!alert) {
      created.push(anomaly);
    } else if (SEVERITY_RANK[anomaly.severity] > SEVERITY_RANK[alert.severity]) {
      await escalateAlert(alert.id, {
        severity: anomaly.severity,
        measuredValue: anomaly.measuredValue,
        referenceValue: anomaly.referenceValue,
        detectedAt,
      });
    } else {
      stillDetectedIds.push(alert.id);
    }
  }

  if (created.length > 0) {
    await insertAlerts(
      created.map((anomaly) => ({
        sensorId: anomaly.sensorId,
        type: anomaly.type,
        severity: anomaly.severity,
        measuredValue: anomaly.measuredValue,
        referenceValue: anomaly.referenceValue,
        firstDetectedAt: detectedAt,
        lastDetectedAt: detectedAt,
      })),
    );
  }
  if (stillDetectedIds.length > 0) {
    await markAlertsDetected(stillDetectedIds, detectedAt);
  }
}
