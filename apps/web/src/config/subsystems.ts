export interface SubsystemInfo {
  name: string;
  badge: string;
}

export const MONITORED_AREA = {
  name: 'Mont-Tremblant Sector Zone',
  coordinates: '[-74.53, 46.18] to [-74.47, 46.22]',
  dimensions: '5×5 km',
} as const;

export const SUBSYSTEM_INFO: readonly SubsystemInfo[] = [
  {
    name: 'Web Frontend (Vite + React 19)',
    badge: 'Port 3000',
  },
  {
    name: 'REST API (Express 5)',
    badge: 'Port 8080',
  },
  {
    name: 'PostgreSQL 18 + PostGIS 3.6',
    badge: 'Port 5432',
  },
  {
    name: 'Simulated IoT Worker',
    badge: 'Batch 200 / 1Hz',
  },
] as const;
