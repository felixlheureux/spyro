import { describe, expect, it } from 'vitest';
import type { Alert } from '@spyro/contracts';
import { filterAlertsByType, sortAlerts } from '../sort-alerts';

function makeAlert(overrides: Partial<Alert>): Alert {
  return {
    id: crypto.randomUUID(),
    sensorId: crypto.randomUUID(),
    type: 'temperature_rise',
    severity: 'info',
    status: 'active',
    measuredValue: 30,
    referenceValue: 20,
    firstDetectedAt: '2026-11-17T10:00:00.000Z',
    lastDetectedAt: '2026-11-17T10:00:00.000Z',
    acknowledgedAt: null,
    resolvedAt: null,
    ...overrides,
  };
}

describe('sortAlerts', () => {
  const old = makeAlert({ severity: 'critical', lastDetectedAt: '2026-11-17T10:00:00.000Z' });
  const recent = makeAlert({ severity: 'info', lastDetectedAt: '2026-11-17T11:00:00.000Z' });

  it('puts the most recent alert first by default', () => {
    expect(sortAlerts([old, recent], 'recent')).toEqual([recent, old]);
  });

  it('puts the most severe alert first when sorting by severity', () => {
    const info = makeAlert({ severity: 'info' });
    const critical = makeAlert({ severity: 'critical' });
    const warning = makeAlert({ severity: 'warning' });

    expect(sortAlerts([info, critical, warning], 'severity')).toEqual([critical, warning, info]);
  });

  it('puts the most recent first at equal severity', () => {
    const older = makeAlert({ lastDetectedAt: '2026-11-17T10:00:00.000Z' });
    const newer = makeAlert({ lastDetectedAt: '2026-11-17T11:00:00.000Z' });

    expect(sortAlerts([older, newer], 'severity')).toEqual([newer, older]);
  });

  it('does not modify the original list', () => {
    const alerts = [old, recent];
    const copy = [...alerts];

    sortAlerts(alerts, 'recent');

    expect(alerts).toEqual(copy);
  });
});

describe('filterAlertsByType', () => {
  const smoke = makeAlert({ type: 'smoke_high' });
  const humidity = makeAlert({ type: 'humidity_drop' });

  it('keeps only the chosen type', () => {
    expect(filterAlertsByType([smoke, humidity], 'smoke_high')).toEqual([smoke]);
  });

  it('keeps every alert with "all"', () => {
    expect(filterAlertsByType([smoke, humidity], 'all')).toEqual([smoke, humidity]);
  });
});
