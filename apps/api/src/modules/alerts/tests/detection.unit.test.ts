import { describe, expect, it } from 'vitest';
import type { TelemetryReadingItem } from '@spyro/contracts';
import type { RecentAverage } from '../../sensors/database.js';
import { detectAnomalies } from '../detection.js';

const SENSOR = '11111111-1111-4111-8111-111111111111';
const OBSERVED_AT = '2026-11-14T15:05:00.000Z';

function reading(values: Partial<TelemetryReadingItem> = {}): TelemetryReadingItem {
  return {
    sensorId: SENSOR,
    observedAt: OBSERVED_AT,
    temperature: 20,
    humidity: 60,
    windSpeed: 5,
    windDirection: 180,
    smoke: 0,
    battery: 90,
    ...values,
  };
}

function average(values: Partial<RecentAverage> = {}): RecentAverage {
  return {
    sensorId: SENSOR,
    temperature: 20,
    temperatureReadings: 300,
    humidity: 60,
    humidityReadings: 300,
    ...values,
  };
}

function severities(values: Partial<TelemetryReadingItem>, reference?: Partial<RecentAverage>) {
  return detectAnomalies([reading(values)], [average(reference)]).map(
    ({ type, severity }) => `${type}:${severity}`,
  );
}

describe('detectAnomalies', () => {
  it('returns no anomaly for a reading close to its average', () => {
    expect(severities({ temperature: 20.1, humidity: 59.5 })).toEqual([]);
  });

  it('grades a temperature rise in °C above the average, capped at warning alone', () => {
    expect(severities({ temperature: 22.9 })).toEqual([]);
    expect(severities({ temperature: 23 })).toEqual(['temperature_rise:info']);
    expect(severities({ temperature: 26 })).toEqual(['temperature_rise:warning']);
    expect(severities({ temperature: 30 })).toEqual(['temperature_rise:warning']);
  });

  it('uses the same °C gaps whatever the average', () => {
    expect(severities({ temperature: 2 }, { temperature: -1 })).toEqual(['temperature_rise:info']);
    expect(severities({ temperature: 38 }, { temperature: 35 })).toEqual(['temperature_rise:info']);
  });

  it('raises a critical alert above 45 °C even for a small rise', () => {
    expect(severities({ temperature: 45 }, { temperature: 44 })).toEqual([]);
    expect(severities({ temperature: 45.5 }, { temperature: 44 })).toEqual([
      'temperature_rise:critical',
    ]);
  });

  it('ignores a temperature drop and a humidity rise', () => {
    expect(severities({ temperature: 10, humidity: 90 })).toEqual([]);
  });

  it('grades a humidity drop in points below the average, capped at warning alone', () => {
    expect(severities({ humidity: 50.1 })).toEqual([]);
    expect(severities({ humidity: 50 })).toEqual(['humidity_drop:info']);
    expect(severities({ humidity: 45 })).toEqual(['humidity_drop:warning']);
    expect(severities({ humidity: 40 })).toEqual(['humidity_drop:warning']);
    // A dry day is not a fire: no absolute humidity threshold.
    expect(severities({ humidity: 5 }, { humidity: 8 })).toEqual([]);
  });

  it('grades smoke on absolute levels without a reference, capped at warning alone', () => {
    expect(severities({ smoke: 34 })).toEqual([]);
    expect(severities({ smoke: 35 })).toEqual(['smoke_high:info']);
    expect(severities({ smoke: 55 })).toEqual(['smoke_high:warning']);
    expect(severities({ smoke: 500 })).toEqual(['smoke_high:warning']);

    const [anomaly] = detectAnomalies([reading({ smoke: 80 })], []);
    expect(anomaly.referenceValue).toBeNull();
  });

  it('raises critical when two signals reach warning on the same reading', () => {
    expect(severities({ temperature: 30, smoke: 55 })).toEqual([
      'temperature_rise:critical',
      'smoke_high:warning',
    ]);
    expect(severities({ humidity: 40, smoke: 150 })).toEqual([
      'humidity_drop:critical',
      'smoke_high:critical',
    ]);
    // An info signal does not corroborate.
    expect(severities({ temperature: 30, smoke: 35 })).toEqual([
      'temperature_rise:warning',
      'smoke_high:info',
    ]);
  });

  it('lets an absolute temperature corroborate the other signals', () => {
    expect(severities({ temperature: 50, smoke: 150 }, { temperatureReadings: 0 })).toEqual([
      'temperature_rise:critical',
      'smoke_high:critical',
    ]);
  });

  it('does not judge variations without enough readings in the reference window', () => {
    expect(severities({ temperature: 26 }, { temperatureReadings: 59 })).toEqual([]);
    expect(severities({ temperature: 26 }, { temperatureReadings: 60 })).toEqual([
      'temperature_rise:warning',
    ]);
    expect(severities({ humidity: 40 }, { humidityReadings: 59 })).toEqual([]);
  });

  it('still applies absolute thresholds without a reliable average', () => {
    const [anomaly] = detectAnomalies([reading({ temperature: 50, humidity: 60 })], []);

    expect(anomaly).toMatchObject({
      type: 'temperature_rise',
      severity: 'critical',
      referenceValue: null,
    });
  });

  it('ignores missing measurements', () => {
    expect(severities({ temperature: null, humidity: null, smoke: null })).toEqual([]);
  });

  it('reports each anomalous measurement with its values', () => {
    const anomalies = detectAnomalies(
      [reading({ temperature: 30, humidity: 40, smoke: 200 })],
      [average()],
    );

    expect(anomalies).toEqual([
      {
        sensorId: SENSOR,
        type: 'temperature_rise',
        severity: 'critical',
        measuredValue: 30,
        referenceValue: 20,
      },
      {
        sensorId: SENSOR,
        type: 'humidity_drop',
        severity: 'critical',
        measuredValue: 40,
        referenceValue: 60,
      },
      {
        sensorId: SENSOR,
        type: 'smoke_high',
        severity: 'critical',
        measuredValue: 200,
        referenceValue: null,
      },
    ]);
  });
});
