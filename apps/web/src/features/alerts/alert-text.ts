import type { Alert, AlertSeverity, AlertType } from '@spyro/contracts';

const TYPE_LABELS: Record<AlertType, string> = {
  temperature_rise: 'Temperature rise',
  humidity_drop: 'Humidity drop',
  smoke_high: 'Smoke detected',
};

const SEVERITY_LABELS: Record<AlertSeverity, string> = {
  info: 'Info',
  warning: 'Warning',
  critical: 'Critical',
};

const UNITS: Record<AlertType, string> = {
  temperature_rise: '°C',
  humidity_drop: '%',
  smoke_high: ' µg/m³',
};

// The humidity gap is in points: 49 % → 5 % is a drop of 44 points, not 44 %.
const GAP_UNITS: Record<AlertType, string> = {
  temperature_rise: '°C',
  humidity_drop: ' pts',
  smoke_high: ' µg/m³',
};

export function alertTitle(alert: Alert): string {
  return `${TYPE_LABELS[alert.type]} · ${SEVERITY_LABELS[alert.severity]}`;
}

// E.g. "24.0°C, 5-min average 18.0°C (+6.0°C)". Smoke has no reference average.
export function alertDescription(alert: Alert): string {
  const unit = UNITS[alert.type];
  const measured = `${alert.measuredValue.toFixed(1)}${unit}`;
  if (alert.referenceValue === null) return measured;

  const gap = alert.measuredValue - alert.referenceValue;
  const sign = gap > 0 ? '+' : '';
  return `${measured}, 5-min average ${alert.referenceValue.toFixed(1)}${unit} (${sign}${gap.toFixed(1)}${GAP_UNITS[alert.type]})`;
}
