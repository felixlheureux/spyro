import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AlertType } from '@spyro/contracts';
import { api } from '@/api';
import { StackedSplit } from '@/components/layout/StackedSplit';
import { SensorDetails } from '@/features/sensors/SensorDetails';
import { useAppStore } from '@/store/app-store';
import { AlertList } from './AlertList';

// Chart that shows the measurement an alert is about.
const ALERT_GRAPH: Record<AlertType, string> = {
  temperature_rise: 'temperature',
  humidity_drop: 'humidity',
  smoke_high: 'smoke',
};

// Alert list on top; below, the opened alert pinned on its sensor, or the selected sensor.
export function AlertsTab() {
  const selectedAlertId = useAppStore((state) => state.selectedAlertId);
  const setSelectedAlertId = useAppStore((state) => state.setSelectedAlertId);
  const selectedSensorId = useAppStore((state) => state.selectedSensorId);
  const setSelectedSensorId = useAppStore((state) => state.setSelectedSensorId);
  const alertsQuery = useQuery(api.alerts.list());
  const alert = alertsQuery.data?.find((item) => item.id === selectedAlertId);
  // A failed refresh keeps showing the last known alert.
  const isStale = alertsQuery.isError || alertsQuery.errorUpdatedAt > alertsQuery.dataUpdatedAt;

  // A resolved alert leaves the list, and its details close.
  useEffect(() => {
    if (selectedAlertId && alertsQuery.isSuccess && !alert) setSelectedAlertId(null);
  }, [selectedAlertId, alertsQuery.isSuccess, alert, setSelectedAlertId]);

  return (
    <StackedSplit
      label="Resize alert list"
      top={<AlertList />}
      bottom={
        alert ? (
          <SensorDetails
            sensorId={alert.sensorId}
            onClose={() => setSelectedAlertId(null)}
            pinnedAlert={alert}
            isPinnedAlertStale={isStale}
            historyFocus={{ graph: ALERT_GRAPH[alert.type], referenceValue: alert.referenceValue }}
          />
        ) : selectedSensorId ? (
          // A sensor picked on the map shows here too: no tab switch needed.
          <SensorDetails sensorId={selectedSensorId} onClose={() => setSelectedSensorId(null)} />
        ) : null
      }
    />
  );
}
