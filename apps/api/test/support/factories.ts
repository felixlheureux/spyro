import crypto from 'node:crypto';
import type { Sensor, TelemetryReading, TelemetryBatchRequest } from '@spyro/contracts';

export function createSensorData(overrides: Partial<Sensor> = {}): Sensor {
  const id = overrides.id ?? crypto.randomUUID();
  const code =
    overrides.code ?? `TEST-SENSOR-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();

  return {
    id,
    code,
    location: {
      type: 'Point',
      coordinates: [-74.505, 46.205],
      ...overrides.location,
    },
    disabledAt: overrides.disabledAt ?? null,
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
  };
}

export function createTelemetryData(
  sensorId: string,
  overrides: Partial<TelemetryReading> = {},
): TelemetryReading {
  const id = overrides.id ?? crypto.randomUUID();
  const now = new Date().toISOString();

  return {
    id,
    sensorId,
    observedAt: overrides.observedAt ?? now,
    temperature: overrides.temperature ?? 24.5,
    humidity: overrides.humidity ?? 45.0,
    windSpeed: overrides.windSpeed ?? 12.0,
    windDirection: overrides.windDirection ?? 270,
    smoke: overrides.smoke ?? 0.02,
    battery: overrides.battery ?? 95,
    createdAt: overrides.createdAt ?? now,
    ...overrides,
  };
}

export function createTelemetryBatchRequest(
  sensorId: string,
  count = 1,
  overrides: Partial<TelemetryReading> = {},
): TelemetryBatchRequest {
  const items = Array.from({ length: count }, (_, i) => ({
    sensorId,
    observedAt: new Date(Date.now() - (count - 1 - i) * 60000).toISOString(),
    temperature: 24.5 + i * 0.5,
    humidity: 45.0 - i * 0.2,
    windSpeed: 12.0,
    windDirection: 270,
    smoke: 0.02,
    battery: 95,
    ...overrides,
  }));

  return { items };
}
