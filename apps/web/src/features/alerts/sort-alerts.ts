import type { Alert, AlertType } from '@spyro/contracts';
import { SEVERITY_RANK } from './severity';

export type AlertTypeFilter = AlertType | 'all';
export type AlertSort = 'recent' | 'severity';

const byLastDetection = (a: Alert, b: Alert) =>
  Date.parse(b.lastDetectedAt) - Date.parse(a.lastDetectedAt);

// Most recently detected first; by severity, most severe first, then most recent.
export function sortAlerts(alerts: Alert[], sortBy: AlertSort): Alert[] {
  return [...alerts].sort((a, b) =>
    sortBy === 'severity'
      ? SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || byLastDetection(a, b)
      : byLastDetection(a, b),
  );
}

export function filterAlertsByType(alerts: Alert[], type: AlertTypeFilter): Alert[] {
  if (type === 'all') return alerts;
  return alerts.filter((alert) => alert.type === type);
}
