import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FireStartResponse } from '@spyro/contracts';
import { useAppStore } from '@/store/app-store';
import { DEFAULT_PREFERENCES, usePreferencesStore } from '@/store/preferences-store';

const initialView = {
  selectedSensorId: null,
  selectedAlertId: null,
  activeFireSimulationId: null,
  activeFireIgnitionCellId: null,
  isDetailsOpen: false,
};

const layers = () => usePreferencesStore.getState().layers;
const setLayerVisible = (layer: 'sensors' | 'fire', visible: boolean) =>
  usePreferencesStore.getState().setLayerVisible(layer, visible);

const confirmedFire: FireStartResponse = {
  simulationId: '550e8400-e29b-41d4-a716-446655440000',
  ignitionCellId: 'example-grid-v1:0:0',
  ignitedAt: '2026-11-15T12:00:00.000Z',
  weather: {
    observedAt: '2026-11-15T12:00:00.000Z',
    temperature: 18.5,
    humidity: 45,
    windSpeed: 12,
    windDirection: 270,
    sources: {
      temperature: 'historical',
      humidity: 'historical',
      wind: 'historical',
    },
  },
};

const nextFire: FireStartResponse = {
  simulationId: '550e8400-e29b-41d4-a716-446655440001',
  ignitionCellId: 'example-grid-v1:1:0',
  ignitedAt: '2026-11-15T12:01:00.000Z',
  weather: confirmedFire.weather,
};

beforeEach(() => {
  useAppStore.setState(initialView);
  usePreferencesStore.setState(DEFAULT_PREFERENCES);
});

afterEach(() => {
  useAppStore.setState(initialView);
});

describe('Fire View State', () => {
  it('clears only the displayed fire and keeps the sensor and alert selections', () => {
    useAppStore.getState().setSelectedSensorId('sensor-1');
    useAppStore.getState().setSelectedAlertId('alert-1');
    useAppStore.getState().showStartedFire(confirmedFire);

    useAppStore.getState().clearFire(confirmedFire.simulationId);

    expect(useAppStore.getState()).toMatchObject({
      activeFireSimulationId: null,
      activeFireIgnitionCellId: null,
      selectedSensorId: 'sensor-1',
      selectedAlertId: 'alert-1',
      isDetailsOpen: true,
    });
  });

  it('does not clear a newer fire when clearing an older displayed fire', () => {
    useAppStore.getState().showStartedFire(nextFire);

    useAppStore.getState().clearFire(confirmedFire.simulationId);

    expect(useAppStore.getState()).toMatchObject({
      activeFireSimulationId: nextFire.simulationId,
      activeFireIgnitionCellId: nextFire.ignitionCellId,
    });
  });

  it.each([true, false])(
    'leaves the layer toggles unchanged when clearing (fire visible: %s)',
    (fire) => {
      useAppStore.getState().showStartedFire(confirmedFire);
      setLayerVisible('fire', fire);
      setLayerVisible('sensors', false);

      useAppStore.getState().clearFire(confirmedFire.simulationId);

      expect(useAppStore.getState().activeFireSimulationId).toBeNull();
      expect(layers()).toMatchObject({ fire, sensors: false });
    },
  );

  it('shows a newly confirmed fire even when the fire layer was hidden', () => {
    useAppStore.getState().setSelectedSensorId('sensor-1');
    setLayerVisible('fire', false);

    useAppStore.getState().showStartedFire(confirmedFire);

    expect(useAppStore.getState()).toMatchObject({
      activeFireSimulationId: confirmedFire.simulationId,
      activeFireIgnitionCellId: confirmedFire.ignitionCellId,
      selectedSensorId: 'sensor-1',
      isDetailsOpen: true,
    });
    expect(layers().fire).toBe(true);
  });

  it('keeps the fire layer hidden when the same fire is shown again', () => {
    useAppStore.getState().showStartedFire(confirmedFire);
    setLayerVisible('fire', false);

    useAppStore.getState().showStartedFire(confirmedFire);

    expect(layers().fire).toBe(false);
  });

  it('keeps hidden sensors hidden when showing a confirmed fire', () => {
    setLayerVisible('sensors', false);

    useAppStore.getState().showStartedFire(confirmedFire);

    expect(layers()).toMatchObject({ sensors: false, fire: true });
  });

  it('replaces both the simulation and ignition cell when another fire is confirmed', () => {
    useAppStore.getState().showStartedFire(confirmedFire);

    useAppStore.getState().showStartedFire(nextFire);

    expect(useAppStore.getState()).toMatchObject({
      activeFireSimulationId: nextFire.simulationId,
      activeFireIgnitionCellId: nextFire.ignitionCellId,
    });
  });

  it('clears the previous ignition cell when switching to another simulation identifier', () => {
    useAppStore.getState().showStartedFire(confirmedFire);

    useAppStore.getState().setActiveFireSimulationId(nextFire.simulationId);

    expect(useAppStore.getState()).toMatchObject({
      activeFireSimulationId: nextFire.simulationId,
      activeFireIgnitionCellId: null,
    });
  });

  it('clears the ignition cell when the active simulation is removed', () => {
    useAppStore.getState().showStartedFire(confirmedFire);

    useAppStore.getState().setActiveFireSimulationId(null);

    expect(useAppStore.getState()).toMatchObject({
      activeFireSimulationId: null,
      activeFireIgnitionCellId: null,
    });
  });

  it('preserves the ignition cell when setting the same simulation identifier again', () => {
    useAppStore.getState().showStartedFire(confirmedFire);

    useAppStore.getState().setActiveFireSimulationId(confirmedFire.simulationId);

    expect(useAppStore.getState()).toMatchObject({
      activeFireSimulationId: confirmedFire.simulationId,
      activeFireIgnitionCellId: confirmedFire.ignitionCellId,
    });
  });
});
