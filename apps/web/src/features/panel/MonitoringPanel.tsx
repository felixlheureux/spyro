import { Activity, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api';
import { StackedSplit } from '@/components/layout/StackedSplit';
import { AlertsTab } from '@/features/alerts/AlertsTab';
import { SensorDetails } from '@/features/sensors/SensorDetails';
import { SensorFleet } from '@/features/sensors/SensorFleet';
import { useAppStore } from '@/store/app-store';
import { usePreferencesStore, type PanelTab } from '@/store/preferences-store';

const BASE_TITLE = 'Spyro — Monitoring';

// Side panel content: Alerts / Sensors tabs. The selected tab is remembered.
export function MonitoringPanel() {
  const tab = usePreferencesStore((state) => state.panelTab);
  const setTab = usePreferencesStore((state) => state.setPanelTab);
  const selectedSensorId = useAppStore((state) => state.selectedSensorId);
  const setSelectedSensorId = useAppStore((state) => state.setSelectedSensorId);
  const { data: alerts = [] } = useQuery(api.alerts.list());
  const { data: sensors } = useQuery(api.sensors.list());
  const activeCount = sensors?.filter((sensor) => sensor.disabledAt === null).length;
  const alertCount = alerts.length;

  // The unresolved count stays visible when the operator is in another browser tab.
  useEffect(() => {
    document.title = alertCount > 0 ? `(${alertCount}) ${BASE_TITLE}` : BASE_TITLE;
    return () => {
      document.title = BASE_TITLE;
    };
  }, [alertCount]);

  const tabs: { value: PanelTab; label: string; detail: string }[] = [
    { value: 'alerts', label: 'Alerts', detail: String(alerts.length) },
    {
      value: 'sensors',
      label: 'Sensors',
      detail: sensors ? `${activeCount}/${sensors.length}` : '',
    },
  ];

  return (
    <>
      <div role="tablist" aria-label="Panel" className="grid shrink-0 grid-cols-2 border-b">
        {tabs.map((item) => {
          const isSelected = tab === item.value;
          return (
            <button
              key={item.value}
              type="button"
              role="tab"
              id={`panel-tab-${item.value}`}
              aria-selected={isSelected}
              aria-controls="panel-tabpanel"
              onClick={() => setTab(item.value)}
              className={`flex min-w-0 items-center justify-center gap-2 border-b-2 py-2 text-xs font-semibold tracking-wider uppercase transition-colors ${
                isSelected
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <span className="truncate">{item.label}</span>
              {item.detail && (
                <span
                  className={`font-normal tabular-nums ${
                    item.value === 'alerts' && alerts.length > 0 ? 'text-red-500' : ''
                  }`}
                >
                  {item.detail}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id="panel-tabpanel"
        aria-labelledby={`panel-tab-${tab}`}
        className="flex min-h-0 flex-1 flex-col"
      >
        {/* Both tabs stay mounted: switching only shows or hides one, instead of rebuilding
            the list, details and chart. A hidden tab's effects stop, so it stops polling. */}
        <Activity mode={tab === 'alerts' ? 'visible' : 'hidden'}>
          <AlertsTab />
        </Activity>
        <Activity mode={tab === 'sensors' ? 'visible' : 'hidden'}>
          <StackedSplit
            top={<SensorFleet />}
            bottom={
              selectedSensorId ? (
                <SensorDetails
                  sensorId={selectedSensorId}
                  onClose={() => setSelectedSensorId(null)}
                />
              ) : null
            }
          />
        </Activity>
      </div>
    </>
  );
}
