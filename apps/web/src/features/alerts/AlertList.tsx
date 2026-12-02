import { memo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { format, parseISO } from 'date-fns';
import type { Alert } from '@spyro/contracts';
import { api } from '@/api';
import { useAppStore } from '@/store/app-store';
import { usePreferencesStore } from '@/store/preferences-store';
import { Button } from '@/components/ui/button';
import { alertDescription, alertTitle } from './alert-text';
import { ResolveAlertButton } from './ResolveAlertButton';
import { ResolveAlertsMenu } from './ResolveAlertsMenu';
import { SEVERITY_BG_CLASSES, SEVERITY_RANK } from './severity';
import {
  filterAlertsByType,
  sortAlerts,
  type AlertSort,
  type AlertTypeFilter,
} from './sort-alerts';

const SORT_OPTIONS: { value: AlertSort; label: string }[] = [
  { value: 'recent', label: 'Recent' },
  { value: 'severity', label: 'Severity' },
];

const TYPE_FILTERS: { value: AlertTypeFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'temperature_rise', label: 'Temperature' },
  { value: 'humidity_drop', label: 'Humidity' },
  { value: 'smoke_high', label: 'Smoke' },
];

type SensorGroup = { sensorId: string; alerts: Alert[] };

// Groups keep the order of their first alert, so the chosen sort orders the groups too.
function groupBySensor(alerts: Alert[]): SensorGroup[] {
  const groups = new Map<string, Alert[]>();
  for (const alert of alerts) {
    groups.set(alert.sensorId, [...(groups.get(alert.sensorId) ?? []), alert]);
  }
  return [...groups].map(([sensorId, items]) => ({ sensorId, alerts: items }));
}

function worstSeverity(alerts: Alert[]) {
  return alerts.reduce((worst, alert) =>
    SEVERITY_RANK[alert.severity] > SEVERITY_RANK[worst.severity] ? alert : worst,
  ).severity;
}

function SegmentedButtons<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="grid gap-1"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((option) => (
        <Button
          key={option.value}
          size="xs"
          variant={value === option.value ? 'default' : 'outline'}
          aria-pressed={value === option.value}
          className="min-w-0"
          onClick={() => onChange(option.value)}
        >
          <span className="truncate">{option.label}</span>
        </Button>
      ))}
    </div>
  );
}

// Memoized: the list is polled every second, and polling keeps unchanged alerts as the same
// objects, so only rows whose alert changed render again.
const AlertRow = memo(function AlertRow({ alert }: { alert: Alert }) {
  const setSelectedAlertId = useAppStore((state) => state.setSelectedAlertId);
  const isNew = alert.status === 'active';

  return (
    <li className="flex items-start gap-1 pr-2 hover:bg-accent">
      <button
        type="button"
        className="flex min-w-0 flex-1 items-start gap-2 py-1.5 pl-6 text-left text-xs"
        onClick={() => setSelectedAlertId(alert.id)}
      >
        <span
          aria-hidden="true"
          className={`mt-1 size-2 shrink-0 rounded-full ${SEVERITY_BG_CLASSES[alert.severity]}`}
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className={`truncate ${isNew ? 'font-semibold' : ''}`}>{alertTitle(alert)}</span>
            {isNew && <span className="shrink-0 text-[10px] text-red-500">New</span>}
          </span>
          <span className="block truncate text-muted-foreground" title={alertDescription(alert)}>
            {alertDescription(alert)}
          </span>
          <span className="block text-muted-foreground">
            last detected{' '}
            <time dateTime={alert.lastDetectedAt}>
              {format(parseISO(alert.lastDetectedAt), 'HH:mm:ss')}
            </time>
          </span>
        </span>
      </button>
      <div className="py-1.5">
        <ResolveAlertButton alertId={alert.id} size="xs" />
      </div>
    </li>
  );
});

export function AlertList() {
  const { data: alerts = [], isPending, isError } = useQuery(api.alerts.list());
  const { data: sensors = [] } = useQuery(api.sensors.list());
  const setHoveredSensorId = useAppStore((state) => state.setHoveredSensorId);
  const sortBy = usePreferencesStore((state) => state.alertSort);
  const setSortBy = usePreferencesStore((state) => state.setAlertSort);
  const typeFilter = usePreferencesStore((state) => state.alertTypeFilter);
  const setTypeFilter = usePreferencesStore((state) => state.setAlertTypeFilter);

  const sensorCodes = new Map(sensors.map((sensor) => [sensor.id, sensor.code]));
  const shownAlerts = sortAlerts(filterAlertsByType(alerts, typeFilter), sortBy);
  const groups = groupBySensor(shownAlerts);
  const activeSensorCount = sensors.filter((sensor) => sensor.disabledAt === null).length;

  return (
    <section aria-label="Unresolved alerts" className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-2 border-b p-3">
        <div className="flex items-center justify-between gap-2 whitespace-nowrap">
          <h2 className="text-xs font-semibold tracking-wider uppercase">Unresolved alerts</h2>
          <div className="flex min-w-0 items-center gap-1">
            <span className="truncate text-xs text-muted-foreground">{alerts.length}</span>
            {shownAlerts.length > 0 && (
              <ResolveAlertsMenu alerts={shownAlerts} filtered={typeFilter !== 'all'} />
            )}
          </div>
        </div>
        <SegmentedButtons
          label="Sort alerts"
          options={SORT_OPTIONS}
          value={sortBy}
          onChange={setSortBy}
        />
        <SegmentedButtons
          label="Filter alerts by type"
          options={TYPE_FILTERS}
          value={typeFilter}
          onChange={setTypeFilter}
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {isPending ? (
          <p className="p-3 text-xs text-muted-foreground">Loading alerts...</p>
        ) : isError && alerts.length === 0 ? (
          <p role="alert" className="p-3 text-xs text-destructive">
            Alerts could not be loaded.
          </p>
        ) : alerts.length === 0 ? (
          <p className="p-3 text-xs text-muted-foreground">
            No alerts in progress.
            {sensors.length > 0 && ` ${activeSensorCount} sensors reporting normally.`}
          </p>
        ) : groups.length === 0 ? (
          <p className="p-3 text-xs text-muted-foreground">No alerts match this filter.</p>
        ) : (
          <ul aria-label="Alerts by sensor" className="py-1">
            {groups.map((group) => {
              const code = sensorCodes.get(group.sensorId) ?? 'Unknown sensor';
              const hasNew = group.alerts.some((alert) => alert.status === 'active');
              return (
                <li
                  key={group.sensorId}
                  onMouseEnter={() => setHoveredSensorId(group.sensorId)}
                  onMouseLeave={() => setHoveredSensorId(null)}
                >
                  <div className="flex items-center gap-2 px-2 pt-1.5 text-xs whitespace-nowrap">
                    <span
                      aria-hidden="true"
                      className={`size-2.5 shrink-0 rounded-sm ${SEVERITY_BG_CLASSES[worstSeverity(group.alerts)]}`}
                    />
                    <span className="truncate font-semibold">{code}</span>
                    {hasNew && <span className="text-[10px] text-red-500">NEW</span>}
                    <span className="ml-auto text-muted-foreground">{group.alerts.length}</span>
                  </div>
                  <ul aria-label={`Alerts for ${code}`}>
                    {group.alerts.map((alert) => (
                      <AlertRow key={alert.id} alert={alert} />
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
