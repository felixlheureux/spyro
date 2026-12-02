import type { TelemetryReading } from '@spyro/contracts';

export type TelemetryGraphConfig = {
  key: keyof Pick<TelemetryReading, 'temperature' | 'humidity' | 'windSpeed' | 'battery' | 'smoke'>;
  label: string;
  // Compact tab label.
  shortLabel: string;
  unit: string;
  color: string;
  visible: boolean;
  domain?: [number, number | 'auto'];
};

// Colours are theme tokens: warm colours stay reserved for alert severity and fire.
export const telemetryGraphs: TelemetryGraphConfig[] = [
  {
    key: 'temperature',
    shortLabel: 'TEMP',
    label: 'Temperature',
    unit: '°C',
    color: 'var(--chart-1)',
    visible: true,
    domain: [-40, 100],
  },
  {
    key: 'humidity',
    shortLabel: 'RH',
    label: 'Humidity',
    unit: '%',
    color: 'var(--chart-3)',
    visible: true,
    domain: [0, 100],
  },
  {
    key: 'windSpeed',
    shortLabel: 'WIND',
    label: 'Wind Speed',
    unit: 'km/h',
    color: 'var(--chart-2)',
    visible: true,
    domain: [0, 60],
  },
  {
    key: 'battery',
    shortLabel: 'BATT',
    label: 'Battery',
    unit: '%',
    color: 'var(--chart-5)',
    visible: true,
    domain: [0, 100],
  },
  {
    key: 'smoke',
    shortLabel: 'PM2.5',
    label: 'Smoke (PM2.5)',
    unit: 'µg/m³',
    color: 'var(--chart-4)',
    visible: true,
    domain: [0, 'auto'],
  },
];
