import { create } from 'zustand';
import type { FireStartResponse } from '@spyro/contracts';
import { usePreferencesStore } from './preferences-store';

export interface AppState {
  selectedSensorId: string | null;
  activeFireSimulationId: string | null;
  activeFireIgnitionCellId: string | null;
  selectedAlertId: string | null;
  isDetailsOpen: boolean;
  isDialerOpen: boolean;
  // Sensor under the pointer in the list, highlighted on the map.
  hoveredSensorId: string | null;
  // "Locate on map": asks the map to centre and zoom on a sensor.
  // The nonce repeats a request for the same sensor.
  sensorFocusRequest: { sensorId: string; nonce: number } | null;
  // Keeps the notification stack open while the pointer is on its Clear all button.
  notificationsExpanded: boolean;
  setNotificationsExpanded: (expanded: boolean) => void;
  setSelectedSensorId: (id: string | null) => void;
  setHoveredSensorId: (id: string | null) => void;
  focusSensor: (id: string) => void;
  setActiveFireSimulationId: (id: string | null) => void;
  showStartedFire: (response: FireStartResponse) => void;
  clearFire: (simulationId: string) => void;
  setSelectedAlertId: (id: string | null) => void;
  setIsDetailsOpen: (open: boolean) => void;
  setDialerOpen: (open: boolean) => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  selectedSensorId: null,
  activeFireSimulationId: null,
  activeFireIgnitionCellId: null,
  selectedAlertId: null,
  isDetailsOpen: false,
  isDialerOpen: false,
  hoveredSensorId: null,
  sensorFocusRequest: null,
  notificationsExpanded: false,
  setNotificationsExpanded: (expanded) => set({ notificationsExpanded: expanded }),
  // The latest selection wins: picking a sensor (map or list) closes the opened alert, so
  // either panel tab shows that sensor.
  setSelectedSensorId: (id) =>
    set({
      selectedSensorId: id,
      isDetailsOpen: id !== null,
      ...(id !== null && { selectedAlertId: null }),
    }),
  setHoveredSensorId: (id) => set({ hoveredSensorId: id }),
  focusSensor: (id) =>
    set((state) => ({
      sensorFocusRequest: { sensorId: id, nonce: (state.sensorFocusRequest?.nonce ?? 0) + 1 },
    })),
  setActiveFireSimulationId: (id) =>
    set((state) => ({
      activeFireSimulationId: id,
      activeFireIgnitionCellId:
        id !== null && id === state.activeFireSimulationId ? state.activeFireIgnitionCellId : null,
    })),
  showStartedFire: ({ simulationId, ignitionCellId }) => {
    // A newly displayed fire must be visible even if the operator had hidden the fire layer.
    if (get().activeFireSimulationId !== simulationId) {
      usePreferencesStore.getState().setLayerVisible('fire', true);
    }
    set({ activeFireSimulationId: simulationId, activeFireIgnitionCellId: ignitionCellId });
  },
  clearFire: (simulationId) =>
    set((state) =>
      state.activeFireSimulationId === simulationId
        ? { activeFireSimulationId: null, activeFireIgnitionCellId: null }
        : state,
    ),
  setSelectedAlertId: (id) => {
    // An opened alert is shown in the Alerts tab, wherever it was opened from.
    if (id !== null) usePreferencesStore.getState().setPanelTab('alerts');
    set({ selectedAlertId: id });
  },
  setIsDetailsOpen: (open) => set({ isDetailsOpen: open }),
  setDialerOpen: (open) => set({ isDialerOpen: open }),
}));
