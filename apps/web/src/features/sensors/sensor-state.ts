import type { AlertSeverity, Sensor } from '@spyro/contracts';
import { SEVERITY_BG_CLASSES } from '@/features/alerts/severity';

// What a sensor's marker colour means. Shared by the map, the legend and the sensor list.
export type SensorState = 'normal' | 'inactive' | AlertSeverity;

// A disabled sensor stays grey: it is excluded from alert analysis.
export function sensorState(
  sensor: Sensor,
  highestSeverity: AlertSeverity | undefined,
): SensorState {
  if (sensor.disabledAt !== null) return 'inactive';
  return highestSeverity ?? 'normal';
}

// Fill per state. Normal: green means "reporting, no alert"; the white edge and dark halo
// keep it apart from green forest. Inactive: mid grey. Warm colours stay reserved for alerts.
export const SENSOR_STATE_BG_CLASSES: Record<SensorState, string> = {
  normal: 'bg-emerald-600',
  inactive: 'bg-zinc-400',
  ...SEVERITY_BG_CLASSES,
};

// Outline for markers and legend swatches: a white edge plus a thin dark halo keeps every
// state visible on topographic, street and satellite basemaps.
export const SENSOR_MARKER_OUTLINE = 'border-2 border-white outline outline-black/60';
