import { memo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Alert, AlertSeverity, Sensor } from '@spyro/contracts';
import { SearchIcon } from 'lucide-react';
import { api } from '@/api';
import { useAppStore } from '@/store/app-store';
import { usePreferencesStore, type SensorFilter } from '@/store/preferences-store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { highestSeverityBySensor, SEVERITY_RANK } from '@/features/alerts/severity';
import { SENSOR_STATE_BG_CLASSES, sensorState } from './sensor-state';

const FILTERS: { value: SensorFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'alerting', label: 'Alerting' },
  { value: 'inactive', label: 'Inactive' },
];

const SEVERITY_TAGS: Record<AlertSeverity, { label: string; className: string }> = {
  info: { label: 'INFO', className: 'bg-yellow-400 text-black' },
  warning: { label: 'WARN', className: 'bg-orange-500 text-white' },
  critical: { label: 'CRIT', className: 'bg-red-600 text-white' },
};

function formatCoordinates(sensor: Sensor) {
  const [longitude, latitude] = sensor.location.coordinates;
  return `${longitude.toFixed(3)}, ${latitude.toFixed(3)}`;
}

function countAlertsBySensor(alerts: Alert[]) {
  const counts = new Map<string, number>();
  for (const alert of alerts) counts.set(alert.sensorId, (counts.get(alert.sensorId) ?? 0) + 1);
  return counts;
}

function matchesFilter(sensor: Sensor, alertCount: number, filter: SensorFilter) {
  if (filter === 'inactive') return sensor.disabledAt !== null;
  if (filter === 'alerting') return sensor.disabledAt === null && alertCount > 0;
  return true;
}

// Memoized: the list re-renders on every alert poll, rows only when their own data changes.
const SensorRow = memo(function SensorRow({
  sensor,
  severity,
  alertCount,
  isSelected,
}: {
  sensor: Sensor;
  severity: AlertSeverity | undefined;
  alertCount: number;
  isSelected: boolean;
}) {
  const setSelectedSensorId = useAppStore((state) => state.setSelectedSensorId);
  const setHoveredSensorId = useAppStore((state) => state.setHoveredSensorId);
  const state = sensorState(sensor, severity);
  const isInactive = state === 'inactive';
  const tag = !isInactive && severity ? SEVERITY_TAGS[severity] : null;

  return (
    <li>
      <button
        type="button"
        aria-current={isSelected || undefined}
        // Selecting never moves the map; "Locate on map" in the details does.
        onClick={() => setSelectedSensorId(isSelected ? null : sensor.id)}
        onMouseEnter={() => setHoveredSensorId(sensor.id)}
        onMouseLeave={() => setHoveredSensorId(null)}
        onFocus={() => setHoveredSensorId(sensor.id)}
        onBlur={() => setHoveredSensorId(null)}
        className={`flex w-full items-center gap-2 border-l-2 px-2 py-1.5 text-left text-xs whitespace-nowrap transition-colors hover:bg-accent ${
          isSelected ? 'border-l-primary bg-accent' : 'border-l-transparent'
        }`}
      >
        <span
          aria-hidden="true"
          className={`size-2 shrink-0 rounded-full ring-1 ring-foreground/60 ${SENSOR_STATE_BG_CLASSES[state]}`}
        />
        <span className={`shrink-0 font-medium ${isInactive ? 'text-muted-foreground' : ''}`}>
          {sensor.code}
        </span>
        {isInactive && (
          <span className="shrink-0 rounded-sm border px-1 text-[10px] text-muted-foreground">
            INACTIVE
          </span>
        )}
        {tag && (
          <span
            className={`shrink-0 rounded-sm px-1 text-[10px] font-semibold ${tag.className}`}
            title={`${alertCount} unresolved alert${alertCount === 1 ? '' : 's'}`}
          >
            {tag.label}
            {alertCount > 1 && ` ×${alertCount}`}
          </span>
        )}
        {/* Coordinates give way first: cut with an ellipsis when the panel is narrow. */}
        <span
          className="min-w-0 flex-1 truncate text-right text-muted-foreground"
          title={formatCoordinates(sensor)}
        >
          [{formatCoordinates(sensor)}]
        </span>
      </button>
    </li>
  );
});

export function SensorFleet() {
  const { data: sensors, isLoading, error } = useQuery(api.sensors.list());
  const { data: alerts = [] } = useQuery(api.alerts.list());
  const selectedSensorId = useAppStore((state) => state.selectedSensorId);
  const filter = usePreferencesStore((state) => state.sensorFilter);
  const setFilter = usePreferencesStore((state) => state.setSensorFilter);
  const [search, setSearch] = useState('');
  // Stable natural order by code (SN-2 before SN-10): rows never jump when alerts change.
  const orderedSensors = [...(sensors ?? [])].sort((a, b) =>
    a.code.localeCompare(b.code, undefined, { numeric: true }),
  );

  const severities = highestSeverityBySensor(alerts);
  const alertCounts = countAlertsBySensor(alerts);
  const query = search.trim().toLowerCase();
  const visibleSensors = orderedSensors
    .filter((sensor) => sensor.code.toLowerCase().includes(query))
    .filter((sensor) => matchesFilter(sensor, alertCounts.get(sensor.id) ?? 0, filter))
    // When filtering on alerting sensors, the most severe come first (then by code).
    .sort((a, b) =>
      filter === 'alerting'
        ? SEVERITY_RANK[severities.get(b.id) ?? 'info'] -
          SEVERITY_RANK[severities.get(a.id) ?? 'info']
        : 0,
    );
  const activeCount = sensors?.filter((sensor) => sensor.disabledAt === null).length ?? 0;

  return (
    <section aria-label="Sensors" className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-2 border-b p-3">
        <div className="flex items-baseline justify-between gap-2 whitespace-nowrap">
          <h2 className="text-xs font-semibold tracking-wider uppercase">Sensors</h2>
          {sensors && (
            <span className="truncate text-xs text-muted-foreground">
              {activeCount}/{sensors.length} active
            </span>
          )}
        </div>
        <div className="relative">
          <SearchIcon
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            aria-label="Search sensors"
            placeholder="Search code"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="h-7 pl-7 text-xs md:text-xs"
          />
        </div>
        <div role="group" aria-label="Filter sensors" className="grid grid-cols-3 gap-1">
          {FILTERS.map((option) => (
            <Button
              key={option.value}
              size="xs"
              variant={filter === option.value ? 'default' : 'outline'}
              aria-pressed={filter === option.value}
              className="min-w-0"
              onClick={() => setFilter(option.value)}
            >
              <span className="truncate">{option.label}</span>
            </Button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {isLoading ? (
          <p className="p-3 text-xs text-muted-foreground">Fetching telemetry nodes from API...</p>
        ) : error ? (
          <div role="alert" className="space-y-1 p-3 text-xs">
            <p className="text-destructive">Failed to load sensor fleet</p>
            <p className="text-muted-foreground">
              Could not connect to API at /api/sensors. Ensure backend server is running.
            </p>
          </div>
        ) : !sensors?.length ? (
          <p className="p-3 text-xs text-muted-foreground">
            No sensors found in database. Run seed script.
          </p>
        ) : visibleSensors.length === 0 ? (
          <p className="p-3 text-xs text-muted-foreground">
            No sensors match this search or filter.
          </p>
        ) : (
          <ul className="py-1">
            {visibleSensors.map((sensor) => (
              <SensorRow
                key={sensor.id}
                sensor={sensor}
                severity={severities.get(sensor.id)}
                alertCount={alertCounts.get(sensor.id) ?? 0}
                isSelected={sensor.id === selectedSensorId}
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
