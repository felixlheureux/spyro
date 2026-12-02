import { z } from 'zod';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

// Also read by the inline script in index.html, which applies the theme before the first paint.
export const PREFERENCES_STORAGE_KEY = 'spyro:ui-preferences';

const ThemeSchema = z.enum(['dark', 'light']);
export type Theme = z.infer<typeof ThemeSchema>;

export const PANEL_WIDTH = { min: 280, default: 340, max: 640 } as const;

export function clampPanelWidth(width: number): number {
  return Math.round(Math.min(PANEL_WIDTH.max, Math.max(PANEL_WIDTH.min, width)));
}

// Sensor list height (px) when a sensor is shown below it. The default fits the list
// header and about 7 rows; the layout also keeps room for the details (StackedSplit).
export const SENSOR_LIST_HEIGHT = { min: 140, default: 520, max: 2000 } as const;

export function clampSensorListHeight(height: number): number {
  return Math.round(Math.min(SENSOR_LIST_HEIGHT.max, Math.max(SENSOR_LIST_HEIGHT.min, height)));
}

const visible = z.boolean().catch(true);

export const HISTORY_PERIODS = [1, 6, 12, 24] as const;
export type HistoryPeriod = (typeof HISTORY_PERIODS)[number];
const HistoryPeriodSchema = z.union(HISTORY_PERIODS.map((hours) => z.literal(hours)));

const SensorFilterSchema = z.enum(['all', 'alerting', 'inactive']);
export type SensorFilter = z.infer<typeof SensorFilterSchema>;

const PanelTabSchema = z.enum(['alerts', 'sensors']);
export type PanelTab = z.infer<typeof PanelTabSchema>;

// Top-left corner of the floating dialer, in px; null: default place.
const PositionSchema = z.object({ x: z.number(), y: z.number() });
export type Position = z.infer<typeof PositionSchema>;

const AlertSortSchema = z.enum(['recent', 'severity']);
const AlertTypeFilterSchema = z.enum(['all', 'temperature_rise', 'humidity_drop', 'smoke_high']);

// Stored preferences are untrusted: a missing or invalid field falls back to its default.
const PreferencesSchema = z.object({
  theme: ThemeSchema.catch('dark'),
  panelWidth: z.number().transform(clampPanelWidth).catch(PANEL_WIDTH.default),
  legendOpen: z.boolean().catch(true),
  basemap: z.enum(['streets', 'topographic', 'satellite']).catch('topographic'),
  sensorFilter: SensorFilterSchema.catch('all'),
  panelTab: PanelTabSchema.catch('sensors'),
  alertSort: AlertSortSchema.catch('recent'),
  alertTypeFilter: AlertTypeFilterSchema.catch('all'),
  historyHours: HistoryPeriodSchema.catch(1),
  sensorListHeight: z.number().transform(clampSensorListHeight).catch(SENSOR_LIST_HEIGHT.default),
  layers: z
    .object({ sensors: visible, fire: visible, zone: visible })
    .catch({ sensors: true, fire: true, zone: true }),
  dialerPosition: PositionSchema.nullable().catch(null),
});
type Preferences = z.infer<typeof PreferencesSchema>;
export type MapLayer = keyof Preferences['layers'];

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'dark',
  panelWidth: PANEL_WIDTH.default,
  legendOpen: true,
  basemap: 'topographic',
  sensorFilter: 'all',
  panelTab: 'sensors',
  alertSort: 'recent',
  alertTypeFilter: 'all',
  historyHours: 1,
  sensorListHeight: SENSOR_LIST_HEIGHT.default,
  layers: { sensors: true, fire: true, zone: true },
  dialerPosition: null,
};

export interface PreferencesState extends Preferences {
  setTheme: (theme: Theme) => void;
  setPanelWidth: (width: number) => void;
  setLegendOpen: (open: boolean) => void;
  setBasemap: (basemap: Preferences['basemap']) => void;
  setPanelTab: (tab: PanelTab) => void;
  setAlertSort: (sort: Preferences['alertSort']) => void;
  setAlertTypeFilter: (filter: Preferences['alertTypeFilter']) => void;
  setSensorFilter: (filter: SensorFilter) => void;
  setHistoryHours: (hours: HistoryPeriod) => void;
  setSensorListHeight: (height: number) => void;
  setLayerVisible: (layer: MapLayer, visible: boolean) => void;
  setDialerPosition: (position: Position) => void;
  resetPreferences: () => void;
}

// Private mode, disabled site data or a full quota must not break the interface:
// preferences then simply live in memory for the session.
const browserStorage: StateStorage = {
  getItem: (name) => {
    try {
      return localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    try {
      localStorage.setItem(name, value);
    } catch {
      // Keep the in-memory value.
    }
  },
  removeItem: (name) => {
    try {
      localStorage.removeItem(name);
    } catch {
      // Nothing stored to remove.
    }
  },
};

export function parsePreferences(stored: unknown): Preferences {
  return PreferencesSchema.catch(DEFAULT_PREFERENCES).parse(stored ?? {});
}

export const usePreferencesStore = create<PreferencesState>()(
  persist(
    (set) => ({
      ...DEFAULT_PREFERENCES,
      setTheme: (theme) => set({ theme }),
      setPanelWidth: (width) => set({ panelWidth: clampPanelWidth(width) }),
      setLegendOpen: (legendOpen) => set({ legendOpen }),
      setBasemap: (basemap) => set({ basemap }),
      setPanelTab: (panelTab) => set({ panelTab }),
      setAlertSort: (alertSort) => set({ alertSort }),
      setAlertTypeFilter: (alertTypeFilter) => set({ alertTypeFilter }),
      setSensorFilter: (sensorFilter) => set({ sensorFilter }),
      setHistoryHours: (historyHours) => set({ historyHours }),
      setSensorListHeight: (height) => set({ sensorListHeight: clampSensorListHeight(height) }),
      setLayerVisible: (layer, isVisible) =>
        set((state) => ({ layers: { ...state.layers, [layer]: isVisible } })),
      setDialerPosition: (dialerPosition) => set({ dialerPosition }),
      resetPreferences: () => set(DEFAULT_PREFERENCES),
    }),
    {
      name: PREFERENCES_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => browserStorage),
      // Persist every preference field, never the actions.
      partialize: (state): Preferences =>
        Object.fromEntries(
          Object.keys(DEFAULT_PREFERENCES).map((key) => [key, state[key as keyof Preferences]]),
        ) as Preferences,
      merge: (stored, current) => ({ ...current, ...parsePreferences(stored) }),
    },
  ),
);
