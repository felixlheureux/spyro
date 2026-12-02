import type { Alert, AlertSeverity } from '@spyro/contracts';

export const SEVERITY_RANK: Record<AlertSeverity, number> = { info: 1, warning: 2, critical: 3 };

// Background color of each severity, shared by the alerts menu and the map.
export const SEVERITY_BG_CLASSES: Record<AlertSeverity, string> = {
  info: 'bg-yellow-400',
  warning: 'bg-orange-500',
  critical: 'bg-red-600',
};

export const SEVERITY_BORDER_CLASSES: Record<AlertSeverity, string> = {
  info: 'border-l-yellow-400',
  warning: 'border-l-orange-500',
  critical: 'border-l-red-600',
};

// Highest severity among each sensor's unresolved alerts.
export function highestSeverityBySensor(alerts: Alert[]): Map<string, AlertSeverity> {
  const severities = new Map<string, AlertSeverity>();
  for (const alert of alerts) {
    const current = severities.get(alert.sensorId);
    if (!current || SEVERITY_RANK[alert.severity] > SEVERITY_RANK[current]) {
      severities.set(alert.sensorId, alert.severity);
    }
  }
  return severities;
}
