import { useEffect } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { Alert } from '@spyro/contracts';
import { api } from '@/api';
import { alertDescription, alertTitle } from './alert-text';
import { ResolveAlertButton } from './ResolveAlertButton';
import { SEVERITY_BG_CLASSES, SEVERITY_BORDER_CLASSES } from './severity';

// The alert opened from the Alerts tab, pinned at the top of its sensor's details.
export function PinnedAlert({ alert, isStale }: { alert: Alert; isStale: boolean }) {
  const { mutate: acknowledge } = useMutation(api.alerts.acknowledge());

  // Opening the details of an alert means the operator has seen it.
  useEffect(() => {
    if (alert.status === 'active') acknowledge(alert.id);
  }, [alert.id, alert.status, acknowledge]);

  return (
    <section
      aria-label="Alert details"
      className={`space-y-2 rounded-sm border border-l-4 p-2 text-xs ${SEVERITY_BORDER_CLASSES[alert.severity]}`}
    >
      <div className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className={`size-2 shrink-0 rounded-full ${SEVERITY_BG_CLASSES[alert.severity]}`}
        />
        <h4 className="min-w-0 truncate font-semibold">{alertTitle(alert)}</h4>
      </div>
      <p className="leading-relaxed text-muted-foreground">{alertDescription(alert)}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        <dt className="text-muted-foreground">Status</dt>
        <dd>
          {alert.acknowledgedAt
            ? `Seen at ${new Date(alert.acknowledgedAt).toLocaleTimeString()}`
            : 'New'}
        </dd>
        <dt className="text-muted-foreground">First detected</dt>
        <dd>{new Date(alert.firstDetectedAt).toLocaleString()}</dd>
        <dt className="text-muted-foreground">Last detected</dt>
        <dd>{new Date(alert.lastDetectedAt).toLocaleString()}</dd>
      </dl>
      {isStale && (
        <p role="alert" className="text-destructive">
          Could not refresh this alert. Showing the last known details.
        </p>
      )}
      <ResolveAlertButton alertId={alert.id} size="xs" />
    </section>
  );
}
