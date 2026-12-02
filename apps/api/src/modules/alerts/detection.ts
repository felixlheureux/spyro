import type { AlertSeverity, AlertType, TelemetryReadingItem } from '@spyro/contracts';
import type { RecentAverage } from '../sensors/database.js';

type Level = { severity: AlertSeverity; threshold: number };

// Reference average window and number of readings required to trust it.
export const REFERENCE_WINDOW_MINUTES = 5;
const MIN_REFERENCE_READINGS = 60;

// Gaps in physical units from the sensor's own average: a percentage of °C or of % RH
// has no physical meaning. Sensor noise (SHT31: ±0.2 °C, ±2 % RH) stays well below info.
const TEMPERATURE_RISE_LEVELS: Level[] = [
  { severity: 'critical', threshold: 10 },
  { severity: 'warning', threshold: 6 },
  { severity: 'info', threshold: 3 },
];
const HUMIDITY_DROP_LEVELS: Level[] = [
  { severity: 'critical', threshold: 20 },
  { severity: 'warning', threshold: 15 },
  { severity: 'info', threshold: 10 },
];

// No ambient weather in the monitored area reaches it: a fire signature on its own.
const CRITICAL_TEMPERATURE = 45;

// Smoke (PM2.5, µg/m³): air-quality levels, only the level matters.
const SMOKE_LEVELS: Level[] = [
  { severity: 'critical', threshold: 150 },
  { severity: 'warning', threshold: 55 },
  { severity: 'info', threshold: 35 },
];

// A single signal can be a glitch, sun on the enclosure or regional haze: critical needs
// at least two signals at warning or above on the same reading.
const CORROBORATING_SIGNALS = 2;

export type Anomaly = {
  sensorId: string;
  type: AlertType;
  severity: AlertSeverity;
  measuredValue: number;
  referenceValue: number | null;
};

function levelFor(levels: Level[], value: number): AlertSeverity | null {
  return levels.find((level) => value >= level.threshold)?.severity ?? null;
}

// The average is used as a reference only when it relies on enough readings.
function reliableReference(value: number | null | undefined, readings = 0): number | null {
  return value != null && readings >= MIN_REFERENCE_READINGS ? value : null;
}

function judgeTemperature(value: number, reference: number | null): AlertSeverity | null {
  if (value > CRITICAL_TEMPERATURE) return 'critical';
  return reference === null ? null : levelFor(TEMPERATURE_RISE_LEVELS, value - reference);
}

function judgeHumidity(value: number, reference: number | null): AlertSeverity | null {
  return reference === null ? null : levelFor(HUMIDITY_DROP_LEVELS, reference - value);
}

// Pure function: receives the active sensors' readings and their averages, without database access.
export function detectAnomalies(
  readings: TelemetryReadingItem[],
  averages: RecentAverage[],
): Anomaly[] {
  const averagesBySensor = new Map(averages.map((average) => [average.sensorId, average]));
  const anomalies: Anomaly[] = [];

  for (const reading of readings) {
    const average = averagesBySensor.get(reading.sensorId);
    const found: Anomaly[] = [];

    if (reading.temperature !== null) {
      const referenceValue = reliableReference(average?.temperature, average?.temperatureReadings);
      const severity = judgeTemperature(reading.temperature, referenceValue);
      if (severity) {
        found.push({
          sensorId: reading.sensorId,
          type: 'temperature_rise',
          severity,
          measuredValue: reading.temperature,
          referenceValue,
        });
      }
    }

    if (reading.humidity !== null) {
      const referenceValue = reliableReference(average?.humidity, average?.humidityReadings);
      const severity = judgeHumidity(reading.humidity, referenceValue);
      if (severity) {
        found.push({
          sensorId: reading.sensorId,
          type: 'humidity_drop',
          severity,
          measuredValue: reading.humidity,
          referenceValue,
        });
      }
    }

    if (reading.smoke !== null) {
      const severity = levelFor(SMOKE_LEVELS, reading.smoke);
      if (severity) {
        found.push({
          sensorId: reading.sensorId,
          type: 'smoke_high',
          severity,
          measuredValue: reading.smoke,
          referenceValue: null,
        });
      }
    }

    const corroborated =
      found.filter((anomaly) => anomaly.severity !== 'info').length >= CORROBORATING_SIGNALS ||
      (reading.temperature !== null && reading.temperature > CRITICAL_TEMPERATURE);
    for (const anomaly of found) {
      if (anomaly.severity === 'critical' && !corroborated) anomaly.severity = 'warning';
      anomalies.push(anomaly);
    }
  }

  return anomalies;
}
