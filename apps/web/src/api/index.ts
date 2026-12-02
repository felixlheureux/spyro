import { alertsApi } from './alerts';
import { callsApi } from './calls';
import { healthApi } from './health';
import { firesApi } from './fires';
import { sensorsApi } from './sensors';
import { weatherApi } from './weather';

export const api = {
  alerts: alertsApi,
  calls: callsApi,
  health: healthApi,
  fires: firesApi,
  sensors: sensorsApi,
  weather: weatherApi,
};

export * from './alerts';
export * from './calls';
export * from './client';
export * from './fires';
export * from './health';
export * from './sensors';
export * from './weather';
