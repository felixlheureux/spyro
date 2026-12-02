import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse, type HttpHandler } from 'msw';
import { setupServer } from 'msw/node';
import {
  FireStartResponseSchema,
  FireStateResponseSchema,
  type FireCell,
  type FireStartResponse,
  type FireWeatherSelection,
} from '@spyro/contracts';
import App from '@/App';
import { RecentreControl, SensorMap } from '../SensorMap';
import { FIRE_IGNITION_GRID_FILL_ID } from '../../fires/FireIgnitionLayer';
import { renderWithClient } from '../../../test/test-utils';
import { useAppStore } from '../../../store/app-store';
import {
  DEFAULT_PREFERENCES,
  usePreferencesStore,
  type MapLayer,
} from '../../../store/preferences-store';

const setLayerVisible = (layer: MapLayer, visible: boolean) =>
  usePreferencesStore.getState().setLayerVisible(layer, visible);
import { EMPTY_FIRE_GEOJSON, toFireGeoJson } from '../../fires/fire-state-to-geojson';
import scenario from '../../../../../../data/fixtures/fire-simulation/scenario.json' with { type: 'json' };

const scenarioStartResponse = FireStartResponseSchema.parse(scenario.startResponse);
const regionalWeather = {
  observedAt: scenarioStartResponse.weather.observedAt,
  temperature: scenarioStartResponse.weather.temperature,
  humidity: scenarioStartResponse.weather.humidity,
  windSpeed: scenarioStartResponse.weather.windSpeed,
  windDirection: scenarioStartResponse.weather.windDirection,
};
const regionalWeatherSelection: FireWeatherSelection = {
  temperature: { source: 'custom', valueC: regionalWeather.temperature },
  humidity: { source: 'custom', valuePercent: regionalWeather.humidity },
  wind: {
    source: 'custom',
    speedKmh: Number(regionalWeather.windSpeed.toFixed(1)),
    directionDegrees: Math.round(regionalWeather.windDirection) % 360,
  },
};

const gridOutline = {
  geometry: { type: 'MultiLineString', coordinates: scenario.cells[0].geometry.coordinates },
};

type MapEventHandler = (...args: unknown[]) => void;

const {
  MockMap,
  MockNavigationControl,
  MockMarker,
  MockGeoJSONSource,
  mockSource,
  sources,
  layers,
  eventHandlers,
  mapInstances,
} = vi.hoisted(() => {
  const eventHandlers: Record<string, MapEventHandler> = {};
  const mapInstances: MockMap[] = [];
  class MockGeoJSONSource {
    type = 'geojson';
    setData = vi.fn().mockResolvedValue(undefined);
  }
  const mockSource = new MockGeoJSONSource();

  const sources: Record<string, unknown> = {};
  const layers: Record<string, unknown> = {};

  class MockMap {
    _container?: HTMLElement;
    constructor(options?: { container?: HTMLElement }) {
      this._container = options?.container;
      mapInstances.push(this);
    }
    addControl = vi.fn();
    on = vi.fn((event: string, ...args: unknown[]) => {
      const cb = (args.length === 2 ? args[1] : args[0]) as MapEventHandler;
      const key = args.length === 2 ? `${event}:${args[0]}` : event;
      eventHandlers[key] = cb;
      if (event === 'load') cb();
    });
    off = vi.fn((event: string, callback: MapEventHandler) => {
      if (eventHandlers[event] === callback) delete eventHandlers[event];
    });
    fitBounds = vi.fn();
    easeTo = vi.fn();
    jumpTo = vi.fn();
    setPadding = vi.fn();
    unproject = vi.fn(([x, y]: [number, number]) => ({ lng: x, lat: y }));
    getZoom = vi.fn().mockReturnValue(12.5);
    getContainer = vi.fn(() => {
      if (!this._container) throw new Error('Map container is unavailable');
      return this._container;
    });
    resize = vi.fn();
    redraw = vi.fn();
    project = vi.fn().mockReturnValue({ x: 400, y: 100 });
    getSource = vi.fn((id: string) => sources[id] ?? null);
    addSource = vi.fn((id: string) => {
      sources[id] = id === 'fire-state' ? mockSource : new MockGeoJSONSource();
    });
    addLayer = vi.fn((layer: { id: string }) => {
      layers[layer.id] = layer;
    });
    getLayer = vi.fn((id: string) => layers[id]);
    removeLayer = vi.fn((id: string) => {
      delete layers[id];
    });
    removeSource = vi.fn((id: string) => {
      delete sources[id];
    });
    setLayoutProperty = vi.fn();
    setFilter = vi.fn();
    setStyle = vi.fn();
    queryRenderedFeatures = vi.fn().mockReturnValue([]);
    getStyle = vi.fn().mockReturnValue({ version: 8, sources: {}, layers: [] });
    remove = vi.fn(() => {
      this.getStyle.mockReturnValue(undefined);
      eventHandlers.remove?.();
    });
    getCanvas = vi.fn().mockReturnValue({ style: { cursor: '' } });
  }

  class MockNavigationControl {}

  class MockMarker {
    options: { element?: HTMLElement };
    constructor(options: { element?: HTMLElement } = {}) {
      this.options = options;
    }
    getElement = () => {
      if (!this.options.element) throw new Error('Marker element is required');
      return this.options.element;
    };
    setLngLat = vi.fn().mockReturnThis();
    addTo = vi.fn((map: MockMap) => {
      if (this.options.element && map._container) {
        map._container.appendChild(this.options.element);
      }
      return this;
    });
    remove = vi.fn(() => {
      if (this.options.element && this.options.element.parentNode) {
        this.options.element.parentNode.removeChild(this.options.element);
      }
    });
  }

  return {
    MockMap,
    MockNavigationControl,
    MockMarker,
    MockGeoJSONSource,
    mockSource,
    sources,
    layers,
    eventHandlers,
    mapInstances,
  };
});

vi.mock('maplibre-gl', () => ({
  Map: MockMap,
  NavigationControl: MockNavigationControl,
  Marker: MockMarker,
  GeoJSONSource: MockGeoJSONSource,
  setWorkerUrl: vi.fn(),
}));

const mockSensors = [
  {
    id: 'sensor-1',
    code: 'SN-01',
    location: { type: 'Point', coordinates: [-74.5, 46.2] },
    disabledAt: null,
  },
  {
    id: 'sensor-2',
    code: 'SN-02',
    location: { type: 'Point', coordinates: [-74.51, 46.21] },
    disabledAt: '2026-01-01T00:00:00.000Z',
  },
];

const mockLatestTelemetry = {
  id: 'reading-1',
  sensorId: 'sensor-1',
  observedAt: '2026-07-01T12:01:00.000Z',
  temperature: 22.3,
  humidity: 55.4,
  windSpeed: 7.2,
  windDirection: 120,
  smoke: 0.02,
  battery: 88,
  createdAt: '2026-07-01T12:01:01.000Z',
};

function mockAlert(sensorId: string, type: string, severity: string) {
  return {
    id: `alert-${sensorId}-${type}`,
    sensorId,
    type,
    severity,
    status: 'active',
    measuredValue: 160,
    referenceValue: null,
    firstDetectedAt: '2026-07-01T12:00:00.000Z',
    lastDetectedAt: '2026-07-01T12:01:00.000Z',
    acknowledgedAt: null,
    resolvedAt: null,
  };
}

function mockSensorApiFetch(
  sensorList = mockSensors,
  fireState?: unknown,
  alertList: unknown[] = [],
) {
  return vi.fn().mockImplementation(async (url: string) => ({
    ok: true,
    json: async () => {
      if (url.endsWith('/fires/grid/outline')) return gridOutline;
      if (url.endsWith('/fires/current')) return { status: 'idle' };
      if (url.endsWith('/state')) return fireState;
      if (url.endsWith('/telemetry/latest')) return mockLatestTelemetry;
      if (url.endsWith('/alerts')) return alertList;
      return sensorList;
    },
  }));
}

// Keep the static outline available in tests focused on other map resources.
function stubSensorApiFetch(fetchMock: (url: string, init?: RequestInit) => unknown) {
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
    url.endsWith('/fires/grid/outline')
      ? Promise.resolve({ ok: true, json: async () => gridOutline })
      : fetchMock(url, init),
  );
}

function startFireStateServer(
  handler: HttpHandler,
  currentHandler: HttpHandler = http.get('/api/fires/current', () =>
    HttpResponse.json({ status: 'idle' }),
  ),
) {
  const server = setupServer(
    currentHandler,
    http.get('/api/weather/current', () => HttpResponse.json(regionalWeather)),
    http.get('/api/fires/grid/outline', () => HttpResponse.json(gridOutline)),
    http.get('/api/alerts', () => HttpResponse.json([])),
    http.get('/api/sensors', () => HttpResponse.json(mockSensors)),
    http.get('/api/fires/grid', () => HttpResponse.json({ cells: scenario.cells })),
    http.get('/api/sensors/:id/telemetry/latest', () => HttpResponse.json(mockLatestTelemetry)),
    http.get('/api/sensors/:id/telemetry/history', () =>
      HttpResponse.json({
        from: '2026-01-01T00:00:00.000Z',
        to: '2026-01-01T01:00:00.000Z',
        items: [],
        totalReadings: 0,
        downsampled: false,
      }),
    ),
    http.get('/api/sensors/:id', ({ params }) =>
      HttpResponse.json(mockSensors.find((sensor) => sensor.id === params.id) ?? mockSensors[0]),
    ),
    handler,
  );
  vi.unstubAllGlobals();
  server.listen({ onUnhandledRequest: 'error' });
  return server;
}

async function confirmFire(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) {
  await waitFor(() =>
    expect(within(dialog).getByRole('button', { name: 'Confirm ignition' })).toBeEnabled(),
  );
  await user.click(within(dialog).getByRole('button', { name: 'Confirm ignition' }));
}

describe('SensorMap Component (DOM Markers)', () => {
  beforeEach(() => {
    useAppStore.setState({
      selectedSensorId: null,
      selectedAlertId: null,
      isDetailsOpen: false,
      activeFireSimulationId: null,
      activeFireIgnitionCellId: null,
    });
    usePreferencesStore.setState(DEFAULT_PREFERENCES);
    vi.restoreAllMocks();
    mockSource.setData.mockClear();
    Object.keys(eventHandlers).forEach((key) => delete eventHandlers[key]);
    Object.keys(sources).forEach((key) => delete sources[key]);
    Object.keys(layers).forEach((key) => delete layers[key]);
    mapInstances.length = 0;

    Object.defineProperty(window, 'WebGLRenderingContext', {
      value: function () {},
      writable: true,
      configurable: true,
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      {} as unknown as RenderingContext,
    );
  });

  it('draws the API grid outline without an obsolete GPS boundary', async () => {
    stubSensorApiFetch(mockSensorApiFetch());
    renderWithClient(<SensorMap />);
    const map = mapInstances[0]!;
    const source = sources['monitored-area-outline'] as InstanceType<typeof MockGeoJSONSource>;

    await waitFor(() => expect(source.setData).toHaveBeenLastCalledWith(gridOutline.geometry));
    expect(map.addLayer).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'monitored-area-line',
        source: 'monitored-area-outline',
        type: 'line',
      }),
    );
    expect(map.addSource).not.toHaveBeenCalledWith('monitored-area', expect.anything());
    expect(map.fitBounds).not.toHaveBeenCalled();
    expect(map.easeTo).not.toHaveBeenCalled();

    act(() => setLayerVisible('zone', false));
    expect(map.setLayoutProperty).toHaveBeenCalledWith('monitored-area-line', 'visibility', 'none');
    act(() => setLayerVisible('zone', true));
    expect(map.setLayoutProperty).toHaveBeenCalledWith(
      'monitored-area-line',
      'visibility',
      'visible',
    );
    expect(source.setData).toHaveBeenLastCalledWith(gridOutline.geometry);
  });

  it('keeps sensors usable while the outline loads', async () => {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const server = startFireStateServer(
      http.get('/api/fires/:simulationId/state', () =>
        HttpResponse.json(scenario.snapshots.initial),
      ),
    );
    server.use(
      http.get('/api/fires/grid/outline', async () => {
        await pending;
        return HttpResponse.json(gridOutline);
      }),
    );
    const { unmount, queryClient } = renderWithClient(<SensorMap />);
    try {
      expect(screen.getByText('Loading monitored area outline...')).toBeVisible();
      await screen.findByTestId('sensor-marker-sensor-1');
      release();
      await waitFor(() =>
        expect(screen.queryByText('Loading monitored area outline...')).not.toBeInTheDocument(),
      );
      expect(screen.getByTestId('sensor-marker-sensor-1')).toBeVisible();
    } finally {
      release();
      unmount();
      queryClient.clear();
      server.close();
    }
  });

  it('reports a missing outline without drawing the old rectangle', async () => {
    const server = startFireStateServer(
      http.get('/api/fires/:simulationId/state', () =>
        HttpResponse.json(scenario.snapshots.initial),
      ),
    );
    server.use(http.get('/api/fires/grid/outline', () => HttpResponse.json({ geometry: null })));
    const { unmount, queryClient } = renderWithClient(<SensorMap />);
    try {
      expect(await screen.findByText('No monitored area outline is available.')).toBeVisible();
      const source = sources['monitored-area-outline'] as InstanceType<typeof MockGeoJSONSource>;
      expect(source.setData).toHaveBeenLastCalledWith(EMPTY_FIRE_GEOJSON);
      expect(screen.getByTestId('sensor-marker-sensor-1')).toBeVisible();
    } finally {
      unmount();
      queryClient.clear();
      server.close();
    }
  });

  it('offers a retry after an outline error without losing sensors or moving the camera', async () => {
    const server = startFireStateServer(
      http.get('/api/fires/:simulationId/state', () =>
        HttpResponse.json(scenario.snapshots.initial),
      ),
    );
    server.use(
      http.get('/api/fires/grid/outline', () =>
        HttpResponse.json({ message: 'Unavailable' }, { status: 503 }),
      ),
    );
    const { unmount, queryClient } = renderWithClient(<SensorMap />);
    const user = userEvent.setup();
    try {
      await waitFor(
        () => expect(screen.getByText('Monitored area outline could not be loaded.')).toBeVisible(),
        { timeout: 5000 },
      );
      expect(screen.getByTestId('sensor-marker-sensor-1')).toBeVisible();
      server.use(http.get('/api/fires/grid/outline', () => HttpResponse.json(gridOutline)));
      await user.click(screen.getByRole('button', { name: 'Retry outline loading' }));
      const source = sources['monitored-area-outline'] as InstanceType<typeof MockGeoJSONSource>;
      await waitFor(() => expect(source.setData).toHaveBeenLastCalledWith(gridOutline.geometry));
      expect(
        screen.queryByText('Monitored area outline could not be loaded.'),
      ).not.toBeInTheDocument();
      expect(mapInstances[0]!.fitBounds).not.toHaveBeenCalled();
      expect(mapInstances[0]!.easeTo).not.toHaveBeenCalled();
    } finally {
      unmount();
      queryClient.clear();
      server.close();
    }
  }, 10000);

  it('does not mark the map as simulated when no fire is active or displayed', async () => {
    const server = startFireStateServer(
      http.get('/api/fires/:simulationId/state', () =>
        HttpResponse.json(scenario.snapshots.initial),
      ),
    );
    const { unmount, queryClient } = renderWithClient(<SensorMap />);
    try {
      await waitFor(() =>
        expect(queryClient.getQueryData(['fires', 'current'])).toEqual({ status: 'idle' }),
      );
      expect(screen.queryByRole('region', { name: 'Simulation status' })).not.toBeInTheDocument();
      expect(screen.queryByTestId('simulation-frame')).not.toBeInTheDocument();
    } finally {
      unmount();
      queryClient.clear();
      server.close();
    }
  });

  it('consults a fresh final snapshot when discovery confirms completion', async () => {
    let active = true;
    let stateReads = 0;
    const initial = FireStateResponseSchema.parse({ ...scenario.snapshots.initial, cells: [] });
    const final = FireStateResponseSchema.parse({
      ...scenario.snapshots.initial,
      cells: scenario.snapshots.initial.cells.map((cell) => ({ ...cell, state: 'burned' })),
    });
    const server = startFireStateServer(
      http.get('/api/fires/:simulationId/state', () => {
        stateReads += 1;
        return HttpResponse.json(active ? initial : final);
      }),
      http.get('/api/fires/current', () =>
        HttpResponse.json(
          active ? { status: 'active', fire: scenario.startResponse } : { status: 'idle' },
        ),
      ),
    );
    const { unmount, queryClient } = renderWithClient(<SensorMap />);
    try {
      await waitFor(() =>
        expect(queryClient.getQueryData(['fires', 'state', initial.simulationId])).toEqual(initial),
      );
      active = false;
      await act(() => queryClient.invalidateQueries({ queryKey: ['fires', 'current'] }));
      await waitFor(() =>
        expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(final)),
      );
      const finalReadCount = stateReads;
      await act(() => new Promise((resolve) => setTimeout(resolve, 1200)));
      expect(stateReads).toBe(finalReadCount);
      expect(useAppStore.getState().activeFireSimulationId).toBe(final.simulationId);
    } finally {
      unmount();
      queryClient.clear();
      server.close();
    }
  });

  it('labels natural completion and retains a simulation label through a lookup failure', async () => {
    let current: 'active' | 'idle' | 'error' = 'active';
    const snapshot = FireStateResponseSchema.parse(scenario.snapshots.firstBurned);
    const server = startFireStateServer(
      http.get('/api/fires/:simulationId/state', () => HttpResponse.json(snapshot)),
      http.get('/api/fires/current', () =>
        current === 'error'
          ? HttpResponse.json(
              { error: { code: 'INTERNAL_ERROR', message: 'Unavailable' } },
              { status: 503 },
            )
          : HttpResponse.json(
              current === 'active'
                ? { status: 'active', fire: scenario.startResponse }
                : { status: 'idle' },
            ),
      ),
    );
    const { unmount, queryClient } = renderWithClient(<SensorMap />);
    try {
      expect(await screen.findByText('SIMULATION IN PROGRESS')).toBeVisible();
      await waitFor(() =>
        expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(snapshot)),
      );
      current = 'idle';
      await act(() => queryClient.invalidateQueries({ queryKey: ['fires', 'current'] }));
      const banner = screen.getByRole('region', { name: 'Simulation status' });
      expect(await within(banner).findByText('SIMULATION ENDED')).toBeVisible();
      expect(within(banner).getByText('Simulated results displayed')).toBeVisible();
      expect(screen.queryByRole('button', { name: 'End simulation' })).not.toBeInTheDocument();
      expect(within(banner).getByRole('button', { name: 'Clear' })).toBeEnabled();
      expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(snapshot));
      expect(useAppStore.getState().activeFireSimulationId).toBe(snapshot.simulationId);
      current = 'error';
      await act(() => queryClient.invalidateQueries({ queryKey: ['fires', 'current'] }));
      expect(await screen.findByText('SIMULATION — STATUS UNAVAILABLE')).toBeVisible();
      expect(screen.queryByText('SIMULATION ENDED')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();
      expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(snapshot));
      current = 'idle';
      await act(() => queryClient.invalidateQueries({ queryKey: ['fires', 'current'] }));
      // Hiding the fire cells keeps the simulation status visible.
      act(() => setLayerVisible('fire', false));
      expect(await screen.findByText('SIMULATION ENDED')).toBeVisible();
      act(() => setLayerVisible('fire', true));
      expect(screen.getByText('SIMULATION ENDED')).toBeVisible();
    } finally {
      unmount();
      queryClient.clear();
      server.close();
    }
  });

  it('clears completed results without restoring them from an in-flight snapshot', async () => {
    const snapshot = FireStateResponseSchema.parse(scenario.snapshots.firstBurned);
    let requests = 0;
    let awaitingSnapshot = false;
    let responseReady = false;
    let releaseSnapshot!: () => void;
    const pendingSnapshot = new Promise<void>((resolve) => {
      releaseSnapshot = resolve;
    });
    const server = startFireStateServer(
      http.get('/api/fires/:simulationId/state', async () => {
        requests += 1;
        if (requests > 1) {
          awaitingSnapshot = true;
          await pendingSnapshot;
          responseReady = true;
        }
        return HttpResponse.json(snapshot);
      }),
    );
    useAppStore.getState().showStartedFire(scenarioStartResponse);
    useAppStore.getState().setSelectedSensorId('sensor-1');
    const user = userEvent.setup();
    const { unmount, queryClient } = renderWithClient(<SensorMap />);
    try {
      expect(await screen.findByText('SIMULATION ENDED')).toBeVisible();
      await waitFor(() =>
        expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(snapshot)),
      );
      act(() => {
        void queryClient.invalidateQueries({ queryKey: ['fires', 'state', snapshot.simulationId] });
      });
      await waitFor(() => expect(awaitingSnapshot).toBe(true));
      await user.click(screen.getByRole('button', { name: 'Clear' }));
      await waitFor(() => expect(mockSource.setData).toHaveBeenLastCalledWith(EMPTY_FIRE_GEOJSON));
      expect(screen.queryByRole('region', { name: 'Simulation status' })).not.toBeInTheDocument();
      releaseSnapshot();
      await waitFor(() => expect(responseReady).toBe(true));
      expect(mockSource.setData).toHaveBeenLastCalledWith(EMPTY_FIRE_GEOJSON);
      expect(useAppStore.getState()).toMatchObject({
        activeFireSimulationId: null,
        activeFireIgnitionCellId: null,
        selectedSensorId: 'sensor-1',
      });
      expect(mapInstances[0]!.setFilter).toHaveBeenLastCalledWith('fire-ignition-cell', [
        '==',
        ['get', 'cellId'],
        '',
      ]);
    } finally {
      releaseSnapshot();
      unmount();
      queryClient.clear();
      server.close();
    }
  });

  it.each([true, false])(
    'ends the fire, keeps results and starts a new one with optional clearing (%s)',
    async (clearBeforeRestart) => {
      const first = scenario.startResponse;
      const next = {
        ...first,
        simulationId: '550e8400-e29b-41d4-a716-446655440001',
        ignitionCellId: scenario.cells[1].cellId,
      };
      let current: typeof first | null = first;
      const stoppedIds: string[] = [];
      let starts = 0;
      let releaseEnd!: () => void;
      const endAcknowledgement = new Promise<void>((resolve) => {
        releaseEnd = resolve;
      });
      const firstSnapshot = FireStateResponseSchema.parse(scenario.snapshots.initial);
      const nextSnapshot = FireStateResponseSchema.parse({
        ...firstSnapshot,
        simulationId: next.simulationId,
        cells: [
          { cellId: next.ignitionCellId, geometry: scenario.cells[1].geometry, state: 'burning' },
        ],
      });
      const server = startFireStateServer(
        http.get('/api/fires/:simulationId/state', ({ params }) =>
          HttpResponse.json(
            params.simulationId === first.simulationId ? firstSnapshot : nextSnapshot,
          ),
        ),
        http.get('/api/fires/current', () =>
          HttpResponse.json(current ? { status: 'active', fire: current } : { status: 'idle' }),
        ),
      );
      server.use(
        http.get('/api/fires/grid', () => HttpResponse.json({ cells: scenario.cells })),
        http.post('/api/fires/:simulationId/stop', async ({ params }) => {
          stoppedIds.push(String(params.simulationId));
          expect(params.simulationId).toBe(first.simulationId);
          await endAcknowledgement;
          current = null;
          return HttpResponse.json({ simulationId: first.simulationId });
        }),
        http.post('/api/fires', async ({ request }) => {
          starts += 1;
          expect(await request.json()).toEqual({
            ignitionPoint: { type: 'Point', coordinates: [-74.49925, 46.20025] },
            weatherSelection: regionalWeatherSelection,
          });
          current = next;
          return HttpResponse.json(next, { status: 201 });
        }),
      );
      useAppStore.getState().setSelectedSensorId('sensor-1');
      useAppStore.getState().setSelectedAlertId('selected-alert');
      setLayerVisible('sensors', false);
      const user = userEvent.setup();
      const { unmount, queryClient } = renderWithClient(
        <SensorMap onFireStarted={useAppStore.getState().showStartedFire} />,
      );
      try {
        await waitFor(() =>
          expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(firstSnapshot)),
        );
        const banner = screen.getByRole('region', { name: 'Simulation status' });
        expect(within(banner).getByText('SIMULATION IN PROGRESS')).toBeVisible();
        await user.click(within(banner).getByRole('button', { name: 'Simulation details' }));
        const burningCount = within(banner).getByText('BURNING').nextElementSibling;
        expect(burningCount).toHaveTextContent('1');
        expect(screen.getByTestId('simulation-frame')).toBeInTheDocument();
        expect(screen.queryByRole('region', { name: 'Fire simulation' })).not.toBeInTheDocument();
        const endButton = screen.getByRole('button', { name: 'End simulation' });
        expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();
        await user.click(endButton);
        await user.click(
          within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }),
        );
        expect(stoppedIds).toEqual([]);
        expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(firstSnapshot));
        await user.click(endButton);
        await user.click(
          within(screen.getByRole('alertdialog', { name: 'End simulation?' })).getByRole('button', {
            name: 'Confirm end',
          }),
        );
        await waitFor(() => expect(stoppedIds).toEqual([first.simulationId]));
        expect(endButton).toBeDisabled();
        expect(screen.getByRole('button', { name: 'Ending simulation...' })).toBeDisabled();
        releaseEnd();
        await waitFor(() => expect(within(banner).getByText('SIMULATION ENDED')).toBeVisible());
        expect(burningCount).toHaveTextContent('0');
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
        expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(firstSnapshot));
        expect(useAppStore.getState()).toMatchObject({
          activeFireSimulationId: first.simulationId,
          activeFireIgnitionCellId: first.ignitionCellId,
          selectedSensorId: 'sensor-1',
          selectedAlertId: 'selected-alert',
        });
        expect(usePreferencesStore.getState().layers.sensors).toBe(false);
        expect(stoppedIds).toEqual([first.simulationId]);
        expect(starts).toBe(0);
        expect(screen.getByRole('group', { name: 'Fire legend' })).toBeVisible();
        expect(screen.queryByRole('button', { name: 'End simulation' })).not.toBeInTheDocument();
        const clear = within(banner).getByRole('button', { name: 'Clear' });
        expect(clear).toBeEnabled();
        if (clearBeforeRestart) {
          await user.click(clear);
          await waitFor(() =>
            expect(mockSource.setData).toHaveBeenLastCalledWith(EMPTY_FIRE_GEOJSON),
          );
          expect(
            screen.queryByRole('region', { name: 'Simulation status' }),
          ).not.toBeInTheDocument();
          expect(screen.queryByRole('group', { name: 'Fire legend' })).not.toBeInTheDocument();
          expect(useAppStore.getState()).toMatchObject({
            activeFireSimulationId: null,
            activeFireIgnitionCellId: null,
            selectedSensorId: 'sensor-1',
            selectedAlertId: 'selected-alert',
          });
          expect(stoppedIds).toEqual([first.simulationId]);
          expect(starts).toBe(0);
        }

        const choose = screen.getByRole('button', { name: 'Simulate fire' });
        await waitFor(() => expect(choose).toBeEnabled());
        await user.click(choose);
        mapInstances[0]!.queryRenderedFeatures.mockReturnValue([
          { layer: { id: 'monitored-area-fill' }, properties: {} },
          {
            layer: { id: FIRE_IGNITION_GRID_FILL_ID },
            properties: { cellId: next.ignitionCellId },
          },
        ]);
        act(() =>
          eventHandlers.click?.({
            point: { x: 100, y: 100 },
            lngLat: { lng: -74.49925, lat: 46.20025 },
          }),
        );
        await confirmFire(
          user,
          await screen.findByRole('dialog', { name: 'Start simulated fire?' }),
        );
        await waitFor(() =>
          expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(nextSnapshot)),
        );
        expect(useAppStore.getState().activeFireSimulationId).toBe(next.simulationId);
        expect(starts).toBe(1);
        expect(stoppedIds).toEqual([first.simulationId]);
      } finally {
        releaseEnd();
        unmount();
        queryClient.clear();
        server.close();
      }
    },
  );

  it('rediscovers a running fire after a reload and keeps its burned cells after idle or errors', async () => {
    const snapshot = FireStateResponseSchema.parse(scenario.snapshots.firstBurned);
    let current: 'active' | 'error' | 'idle' = 'active';
    let lookups = 0;
    const server = startFireStateServer(
      http.get('/api/fires/:simulationId/state', ({ params }) => {
        expect(params.simulationId).toBe(scenario.startResponse.simulationId);
        return HttpResponse.json(snapshot);
      }),
      http.get('/api/fires/current', () => {
        lookups += 1;
        if (current === 'error')
          return HttpResponse.json(
            { error: { code: 'INTERNAL_ERROR', message: 'Unavailable' } },
            { status: 503 },
          );
        return HttpResponse.json(
          current === 'active'
            ? { status: 'active', fire: scenario.startResponse }
            : { status: 'idle' },
        );
      }),
    );
    useAppStore.getState().setSelectedSensorId('sensor-1');
    expect(useAppStore.getState().activeFireSimulationId).toBeNull();
    const { unmount, queryClient } = renderWithClient(<SensorMap />);
    try {
      await waitFor(() =>
        expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(snapshot)),
      );
      expect(useAppStore.getState()).toMatchObject({
        activeFireSimulationId: scenario.startResponse.simulationId,
        activeFireIgnitionCellId: scenario.startResponse.ignitionCellId,
        selectedSensorId: 'sensor-1',
      });
      expect(mapInstances[0]!.setFilter).toHaveBeenLastCalledWith('fire-ignition-cell', [
        '==',
        ['get', 'cellId'],
        scenario.startResponse.ignitionCellId,
      ]);
      expect(screen.getByRole('region', { name: 'Simulation status' })).not.toHaveAttribute(
        'data-start-entry',
      );
      act(() => setLayerVisible('fire', false));
      mapInstances[0]!.fitBounds.mockClear();
      mapInstances[0]!.resize.mockClear();
      const beforeRepeat = lookups;
      await waitFor(() => expect(lookups).toBeGreaterThan(beforeRepeat), { timeout: 2500 });
      expect(usePreferencesStore.getState().layers.fire).toBe(false);
      expect(screen.getByRole('region', { name: 'Simulation status' })).not.toHaveAttribute(
        'data-start-entry',
      );
      current = 'error';
      await act(() => queryClient.invalidateQueries({ queryKey: ['fires', 'current'] }));
      expect(useAppStore.getState().activeFireSimulationId).toBe(snapshot.simulationId);
      expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(snapshot));
      current = 'idle';
      await act(() => queryClient.invalidateQueries({ queryKey: ['fires', 'current'] }));
      expect(useAppStore.getState().activeFireSimulationId).toBe(snapshot.simulationId);
      expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(snapshot));
      expect(mapInstances[0]!.fitBounds).not.toHaveBeenCalled();
      expect(mapInstances[0]!.resize).not.toHaveBeenCalled();
    } finally {
      unmount();
      queryClient.clear();
      server.close();
    }
  });

  it('waits for a confirmed current fire before requesting its snapshot', async () => {
    let confirmed = false;
    let snapshotRequests = 0;
    const snapshot = FireStateResponseSchema.parse(scenario.snapshots.initial);
    const server = startFireStateServer(
      http.get('/api/fires/:simulationId/state', () => {
        snapshotRequests += 1;
        return HttpResponse.json(snapshot);
      }),
      http.get('/api/fires/current', () =>
        HttpResponse.json(
          confirmed ? { status: 'active', fire: scenario.startResponse } : { status: 'starting' },
        ),
      ),
    );
    const { unmount, queryClient } = renderWithClient(<SensorMap />);
    try {
      expect(await screen.findByText('SIMULATION STARTING')).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Simulate fire' })).not.toBeInTheDocument();
      expect(snapshotRequests).toBe(0);
      expect(useAppStore.getState().activeFireSimulationId).toBeNull();
      confirmed = true;
      await waitFor(
        () => expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(snapshot)),
        { timeout: 3000 },
      );
      expect(snapshotRequests).toBeGreaterThan(0);
      expect(screen.getByText('SIMULATION IN PROGRESS')).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Simulate fire' })).not.toBeInTheDocument();
    } finally {
      unmount();
      queryClient.clear();
      server.close();
    }
  });

  it('shows the existing fire after a refused start without submitting a second command', async () => {
    let occupied = false;
    let commands = 0;
    const snapshot = FireStateResponseSchema.parse(scenario.snapshots.initial);
    const server = startFireStateServer(
      http.get('/api/fires/:simulationId/state', () => HttpResponse.json(snapshot)),
      http.get('/api/fires/current', () =>
        HttpResponse.json(
          occupied ? { status: 'active', fire: scenario.startResponse } : { status: 'idle' },
        ),
      ),
    );
    server.use(
      http.get('/api/fires/grid', () => HttpResponse.json({ cells: scenario.cells })),
      http.post('/api/fires', () => {
        commands += 1;
        occupied = true;
        return HttpResponse.json(
          { error: { code: 'CONFLICT', message: 'Occupied' } },
          { status: 409 },
        );
      }),
    );
    const user = userEvent.setup();
    const { unmount, queryClient } = renderWithClient(<SensorMap />);
    try {
      const choose = screen.getByRole('button', { name: 'Simulate fire' });
      await waitFor(() => expect(choose).toBeEnabled());
      await user.click(choose);
      mapInstances[0]!.queryRenderedFeatures.mockReturnValue([
        { layer: { id: 'monitored-area-fill' }, properties: {} },
        {
          layer: { id: FIRE_IGNITION_GRID_FILL_ID },
          properties: { cellId: scenario.startResponse.ignitionCellId },
        },
      ]);
      act(() =>
        eventHandlers.click?.({
          point: { x: 100, y: 100 },
          lngLat: { lng: -74.49975, lat: 46.20025 },
        }),
      );
      await confirmFire(user, await screen.findByRole('dialog', { name: 'Start simulated fire?' }));
      await waitFor(() =>
        expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(snapshot)),
      );
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(useAppStore.getState().activeFireSimulationId).toBe(snapshot.simulationId);
      expect(commands).toBe(1);
      expect(await screen.findByText('SIMULATION IN PROGRESS')).toBeVisible();
      expect(screen.getByText('A fire is already active or awaiting confirmation.')).toBeVisible();
      expect(screen.queryByRole('region', { name: 'Fire simulation' })).not.toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Simulation status' })).not.toHaveAttribute(
        'data-start-entry',
      );
    } finally {
      unmount();
      queryClient.clear();
      server.close();
    }
  });

  it('renders the map with its Layers panel', () => {
    stubSensorApiFetch(
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockSensors,
      }),
    );

    renderWithClient(<SensorMap />);

    expect(screen.getByText(/mont-tremblant sector zone/i)).toBeInTheDocument();
    expect(screen.getByText(/selected/i)).toBeInTheDocument();
    // Every marker colour shows how many sensors it covers.
    expect(screen.getByText('Normal (0)')).toBeInTheDocument();
    expect(screen.getByText('Inactive (0)')).toBeInTheDocument();
    expect(screen.getByText('Info (0)')).toBeInTheDocument();
    expect(screen.getByText('Warning (0)')).toBeInTheDocument();
    expect(screen.getByText('Critical (0)')).toBeInTheDocument();
    expect(screen.getAllByText(/5×5 km zone/i).length).toBeGreaterThan(0);
    expect(screen.getByTestId('sensor-map-canvas')).toBeInTheDocument();
  });

  it('frames the monitored area once, then keeps the view when the layout changes', async () => {
    const layout = { width: 1000, height: 600 };
    const observers: LayoutResizeObserver[] = [];
    class LayoutResizeObserver {
      callback: ResizeObserverCallback;
      observe = vi.fn<(target: Element) => void>();
      unobserve = vi.fn<(target: Element) => void>();
      disconnect = vi.fn();

      constructor(callback: ResizeObserverCallback) {
        this.callback = callback;
        observers.push(this);
      }

      notify() {
        this.callback([], this as unknown as ResizeObserver);
      }
    }
    vi.stubGlobal('ResizeObserver', LayoutResizeObserver);
    stubSensorApiFetch(
      vi.fn().mockImplementation(async (url: string) => ({
        ok: true,
        json: async () => (url === '/api/fires/grid' ? { cells: [] } : mockSensors),
      })),
    );
    const rectangles = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(() => new DOMRect(0, 0, layout.width, layout.height));
    const removeListener = vi.spyOn(window, 'removeEventListener');
    const { unmount, queryClient } = renderWithClient(<SensorMap />);
    let didUnmount = false;

    try {
      const map = mapInstances[0]!;
      const bounds = [
        [-74.535, 46.175],
        [-74.465, 46.225],
      ];
      await waitFor(() =>
        expect(map.fitBounds).toHaveBeenCalledWith(bounds, {
          padding: { top: 25, right: 25, bottom: 25, left: 25 },
          duration: 0,
        }),
      );
      expect(map.fitBounds).toHaveBeenCalledOnce();
      const observer = observers.at(-1)!;
      expect(observer.observe).toHaveBeenCalledWith(screen.getByTestId('sensor-map-canvas'));
      map.fitBounds.mockClear();
      map.resize.mockClear();
      map.redraw.mockClear();

      // A new size (side panel or window) resizes the canvas but keeps pan and zoom.
      layout.width = 700;
      act(() => observer.notify());
      expect(map.resize).toHaveBeenCalledOnce();
      expect(map.redraw).toHaveBeenCalledOnce();
      expect(map.fitBounds).not.toHaveBeenCalled();

      layout.height = 500;
      act(() => window.dispatchEvent(new Event('resize')));
      expect(map.resize).toHaveBeenCalledTimes(2);
      expect(map.fitBounds).not.toHaveBeenCalled();

      // An unchanged size does nothing.
      act(() => observer.notify());
      expect(map.resize).toHaveBeenCalledTimes(2);

      unmount();
      didUnmount = true;
      expect(observer.disconnect).toHaveBeenCalledOnce();
      expect(removeListener).toHaveBeenCalledWith('resize', observer.callback);
    } finally {
      if (!didUnmount) unmount();
      queryClient.clear();
      rectangles.mockRestore();
      removeListener.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('keeps overlays, controls and framing in the area the floating panels leave visible', async () => {
    const observers: Array<{
      callback: ResizeObserverCallback;
      observe: ReturnType<typeof vi.fn>;
    }> = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn();
        disconnect = vi.fn();
        constructor(public callback: ResizeObserverCallback) {
          observers.push(this);
        }
      },
    );
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [] }));
    const viewport = document.createElement('div');
    // The map covers the window; the top bar and side panel leave x 368–992, y 56–592.
    const layout = { panelRight: 368 };
    const rectangles = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        return this === viewport
          ? new DOMRect(layout.panelRight, 56, 992 - layout.panelRight, 536)
          : new DOMRect(0, 0, 1000, 600);
      });
    const { unmount, queryClient } = renderWithClient(
      <SensorMap viewportRef={{ current: viewport }} />,
    );

    try {
      const map = mapInstances[0]!;
      await waitFor(() => expect(map.fitBounds).toHaveBeenCalledOnce());
      // Framing targets the visible area: the camera padding is set first.
      expect(map.setPadding).toHaveBeenCalledWith({ top: 56, right: 8, bottom: 8, left: 368 });
      expect(map.setPadding.mock.invocationCallOrder[0]).toBeLessThan(
        map.fitBounds.mock.invocationCallOrder[0]!,
      );
      const area = screen.getByTestId('sensor-map-canvas').parentElement!.parentElement!;
      expect(area.style.getPropertyValue('--map-inset-left')).toBe('368px');
      expect(area.style.getPropertyValue('--map-inset-top')).toBe('56px');
      expect(observers.at(-1)!.observe).toHaveBeenCalledWith(viewport);

      // Widening the panel moves the padding but leaves what is on screen in place.
      layout.panelRight = 468;
      act(() => observers.at(-1)!.callback([], {} as ResizeObserver));
      expect(map.resize).toHaveBeenCalledOnce();
      expect(map.unproject).toHaveBeenCalledWith([730, 324]);
      expect(map.jumpTo).toHaveBeenCalledWith({
        center: { lng: 730, lat: 324 },
        padding: { top: 56, right: 8, bottom: 8, left: 468 },
      });
      expect(area.style.getPropertyValue('--map-inset-left')).toBe('468px');
      expect(map.fitBounds).toHaveBeenCalledOnce();
    } finally {
      unmount();
      queryClient.clear();
      rectangles.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('adds a control that recentres on the monitored area', async () => {
    stubSensorApiFetch(vi.fn().mockResolvedValue({ ok: true, json: async () => [] }));
    const user = userEvent.setup();

    renderWithClient(<SensorMap />);

    const map = mapInstances[0]!;
    const control = map.addControl.mock.calls
      .map(([candidate]) => candidate)
      .find((candidate) => candidate instanceof RecentreControl);
    expect(control).toBeDefined();
    const element = (control as RecentreControl).onAdd();
    document.body.append(element);
    map.fitBounds.mockClear();

    await user.click(within(element).getByRole('button', { name: 'Recentre on monitored area' }));

    expect(map.fitBounds).toHaveBeenCalledWith(
      [
        [-74.535, 46.175],
        [-74.465, 46.225],
      ],
      { padding: { top: 25, right: 25, bottom: 25, left: 25 } },
    );
    (control as RecentreControl).onRemove();
    expect(element.isConnected).toBe(false);
  });

  it('renders DOM markers for sensors and toggles selection on marker click', async () => {
    stubSensorApiFetch(
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockSensors,
      }),
    );

    renderWithClient(<SensorMap />);

    await waitFor(() => {
      expect(screen.getByText('1/2 active')).toBeInTheDocument();
    });

    // Check that DOM markers are rendered inside the container
    const marker1 = await screen.findByTestId('sensor-marker-sensor-1');
    expect(marker1).toBeInTheDocument();

    // Click marker to select
    act(() => {
      fireEvent.click(marker1);
    });
    expect(useAppStore.getState().selectedSensorId).toBe('sensor-1');

    // Click again to deselect
    const activeMarker = await screen.findByTestId('sensor-marker-sensor-1');
    act(() => {
      fireEvent.click(activeMarker);
    });
    expect(useAppStore.getState().selectedSensorId).toBeNull();
  });

  it('starts a fire from the map and shows a single status pill with one End action', async () => {
    const user = userEvent.setup();
    const cell: FireCell = {
      cellId: 'example-grid-v1:0:0',
      column: 0,
      row: 0,
      isWater: false,
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-74.5, 46.2],
            [-74.4995, 46.2],
            [-74.4995, 46.2005],
            [-74.5, 46.2005],
            [-74.5, 46.2],
          ],
        ],
      },
    };
    const confirmedFire: FireStartResponse = {
      simulationId: '550e8400-e29b-41d4-a716-446655440000',
      ignitionCellId: cell.cellId,
      ignitedAt: '2026-11-14T12:00:00.000Z',
      weather: {
        observedAt: '2026-11-14T12:00:00.000Z',
        temperature: 18.56,
        humidity: 45.4,
        windSpeed: 12.6,
        windDirection: 270.4,
        sources: {
          temperature: 'historical',
          humidity: 'historical',
          wind: 'historical',
        },
      },
    };
    let requestBody: unknown;
    let startRequestCount = 0;
    let currentFire = confirmedFire;
    let active = false;
    const server = setupServer(
      http.get('/api/fires/grid/outline', () => HttpResponse.json(gridOutline)),
      http.get('/api/fires/current', () =>
        HttpResponse.json(active ? { status: 'active', fire: currentFire } : { status: 'idle' }),
      ),
      http.get('/api/alerts', () => HttpResponse.json([])),
      http.get('/api/sensors', () => HttpResponse.json(mockSensors)),
      http.get('/api/sensors/:id/telemetry/latest', () => HttpResponse.json(mockLatestTelemetry)),
      http.get('/api/fires/grid', () => HttpResponse.json({ cells: [cell] })),
      http.get('/api/weather/current', () =>
        HttpResponse.json({
          observedAt: confirmedFire.weather.observedAt,
          temperature: confirmedFire.weather.temperature,
          humidity: confirmedFire.weather.humidity,
          windSpeed: confirmedFire.weather.windSpeed,
          windDirection: confirmedFire.weather.windDirection,
        }),
      ),
      http.post('/api/fires', async ({ request }) => {
        startRequestCount += 1;
        requestBody = await request.json();
        active = true;
        return HttpResponse.json(confirmedFire, { status: 201 });
      }),
      http.get('/api/fires/:simulationId/state', ({ params }) =>
        HttpResponse.json({
          simulationId: params.simulationId,
          asOf: confirmedFire.ignitedAt,
          cells: [{ cellId: cell.cellId, geometry: cell.geometry, state: 'burning' }],
        }),
      ),
    );
    vi.unstubAllGlobals();
    server.listen({ onUnhandledRequest: 'error' });
    const onFireStarted = vi.fn();
    const { unmount, queryClient } = renderWithClient(<SensorMap onFireStarted={onFireStarted} />);

    try {
      const marker = await screen.findByTestId('sensor-marker-sensor-1');
      fireEvent.click(marker);
      expect(useAppStore.getState().selectedSensorId).toBe('sensor-1');
      const choosePoint = screen.getByRole('button', { name: 'Simulate fire' });
      await waitFor(() => expect(choosePoint).toBeEnabled());
      await user.click(choosePoint);

      expect(marker).toHaveAttribute('aria-disabled', 'true');
      expect(marker).toHaveAttribute('tabindex', '-1');
      expect(marker.parentElement).toHaveStyle({ pointerEvents: 'none' });
      const map = mapInstances[0]!;
      map.queryRenderedFeatures.mockReturnValue([
        { layer: { id: 'monitored-area-fill' }, properties: {} },
        { layer: { id: FIRE_IGNITION_GRID_FILL_ID }, properties: { cellId: cell.cellId } },
      ]);
      act(() => {
        eventHandlers.click?.({
          point: { x: 100, y: 100 },
          lngLat: { lng: -74.49975123, lat: 46.20025123 },
        });
      });

      // Picking stays on until the confirmation is answered.
      expect(marker).toHaveAttribute('aria-disabled', 'true');
      expect(useAppStore.getState().selectedSensorId).toBe('sensor-1');
      expect(
        await screen.findByRole('dialog', { name: 'Start simulated fire?' }),
      ).toHaveTextContent('Ignition at longitude -74.49975, latitude 46.20025.');
      expect(onFireStarted).not.toHaveBeenCalled();
      await confirmFire(user, screen.getByRole('dialog', { name: 'Start simulated fire?' }));

      await waitFor(() => expect(onFireStarted).toHaveBeenCalledExactlyOnceWith(confirmedFire));
      expect(requestBody).toEqual({
        ignitionPoint: { type: 'Point', coordinates: [-74.49975123, 46.20025123] },
        weatherSelection: {
          temperature: { source: 'custom', valueC: 18.6 },
          humidity: { source: 'custom', valuePercent: 45.4 },
          wind: { source: 'custom', speedKmh: 12.6, directionDegrees: 270 },
        },
      });
      expect(screen.queryByRole('region', { name: 'Fire simulation' })).not.toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(marker).toHaveAttribute('aria-disabled', 'false');
      expect(marker.parentElement).not.toHaveStyle({ pointerEvents: 'none' });
      const banner = screen.getByRole('region', { name: 'Simulation status' });
      expect(banner).toHaveAttribute('data-start-entry', 'true');
      expect(within(banner).getByText('SIMULATION IN PROGRESS')).toBeVisible();
      await user.click(within(banner).getByRole('button', { name: 'Simulation details' }));
      const weatherSummary = within(banner).getByLabelText('Weather used in simulation');
      expect(within(weatherSummary).getByText('TEMP')).toBeVisible();
      expect(within(weatherSummary).getByText('18.6 °C (current)')).toBeVisible();
      expect(within(weatherSummary).getByText('RH')).toBeVisible();
      expect(within(weatherSummary).getByText('45 % (current)')).toBeVisible();
      expect(within(weatherSummary).getByText('WIND')).toBeVisible();
      expect(within(weatherSummary).getByText('13 km/h from 270° (current)')).toBeVisible();
      expect(screen.getByRole('button', { name: 'End simulation' })).toBeEnabled();
      expect(screen.getAllByRole('button', { name: 'End simulation' })).toHaveLength(1);
      expect(screen.queryByRole('button', { name: 'Simulate fire' })).not.toBeInTheDocument();
      expect(screen.getByTestId('simulation-frame')).toBeInTheDocument();
      expect(useAppStore.getState().selectedSensorId).toBe('sensor-1');

      await user.click(screen.getByRole('button', { name: 'End simulation' }));
      const endDialog = await screen.findByRole('alertdialog', { name: 'End simulation?' });
      await user.click(within(endDialog).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      await act(() => queryClient.invalidateQueries({ queryKey: ['fires', 'current'] }));
      expect(screen.getByRole('region', { name: 'Simulation status' })).toBe(banner);
      expect(banner).toHaveAttribute('data-start-entry', 'true');

      // Another fire discovered later does not replay the local entry animation.
      currentFire = {
        ...confirmedFire,
        simulationId: '550e8400-e29b-41d4-a716-446655440001',
      };
      await act(() => queryClient.invalidateQueries({ queryKey: ['fires', 'current'] }));
      await waitFor(() => expect(banner).not.toHaveAttribute('data-start-entry'));
      expect(screen.getByRole('button', { name: 'End simulation' })).toBeEnabled();
      expect(startRequestCount).toBe(1);
      expect(onFireStarted).toHaveBeenCalledExactlyOnceWith(confirmedFire);
    } finally {
      unmount();
      queryClient.clear();
      server.close();
    }
  });

  // Renders the whole App, starts a fire and waits for a real 1 s fire-state poll: about
  // 2.6 s locally, twice that on CI runners, so it needs more than the default 5 s.
  it('displays a fire from the App confirmation and polls its state without moving the camera', async () => {
    const user = userEvent.setup();
    const initialSnapshot = FireStateResponseSchema.parse(scenario.snapshots.initial);
    const nextSnapshot = FireStateResponseSchema.parse(scenario.snapshots.firstBurned);
    const requestedSimulations: string[] = [];
    let snapshot = initialSnapshot;
    let requestBody: unknown;
    let startRequestCount = 0;
    let fireStatus: 'idle' | 'starting' | 'active' = 'idle';
    let confirmStart!: () => void;
    const startAcknowledgement = new Promise<void>((resolve) => {
      confirmStart = resolve;
    });
    const server = setupServer(
      http.get('/api/fires/grid/outline', () => HttpResponse.json(gridOutline)),
      http.get('/api/fires/current', () =>
        HttpResponse.json(
          fireStatus === 'active'
            ? { status: 'active', fire: scenario.startResponse }
            : { status: fireStatus },
        ),
      ),
      http.get('/api/alerts', () => HttpResponse.json([])),
      http.get('/api/health', () => HttpResponse.json({ status: 'ok' })),
      http.get('/api/ready', () => HttpResponse.json({ status: 'ready', database: 'connected' })),
      http.get('/api/weather/current', () =>
        HttpResponse.json({
          observedAt: '2026-11-11T12:00:00.000Z',
          temperature: 23.85,
          humidity: 43.5,
          windSpeed: 6,
          windDirection: 120,
        }),
      ),
      http.get('/api/sensors', () => HttpResponse.json(mockSensors)),
      http.get('/api/sensors/:id', ({ params }) =>
        HttpResponse.json(mockSensors.find((sensor) => sensor.id === params.id)),
      ),
      http.get('/api/sensors/:id/telemetry/latest', () => HttpResponse.json(mockLatestTelemetry)),
      http.get('/api/fires/grid', () =>
        HttpResponse.json({
          cells: [
            ...scenario.cells,
            {
              ...scenario.cells[0],
              cellId: 'example-water-cell',
              column: 3,
              isWater: true,
            },
          ],
        }),
      ),
      http.post('/api/fires', async ({ request }) => {
        startRequestCount += 1;
        requestBody = await request.json();
        fireStatus = 'starting';
        await startAcknowledgement;
        fireStatus = 'active';
        return HttpResponse.json(scenario.startResponse, { status: 201 });
      }),
      http.get('/api/fires/:simulationId/state', ({ params }) => {
        requestedSimulations.push(String(params.simulationId));
        return HttpResponse.json(snapshot);
      }),
    );
    vi.unstubAllGlobals();
    server.listen({ onUnhandledRequest: 'error' });
    const { unmount } = render(<App />);

    try {
      // A newly confirmed fire turns its hidden layer back on.
      act(() => setLayerVisible('fire', false));
      fireEvent.click(await screen.findByTestId('sensor-marker-sensor-1'));
      await screen.findByRole('button', { name: 'Close details' });
      const launcher = screen.getByRole('button', { name: 'Simulate fire' });
      await waitFor(() => expect(launcher).toBeEnabled());
      await user.click(launcher);
      const panel = screen.getByRole('region', { name: 'Fire simulation' });

      const map = mapInstances[0]!;
      map.queryRenderedFeatures.mockReturnValue([
        { layer: { id: 'monitored-area-fill' }, properties: {} },
        {
          layer: { id: FIRE_IGNITION_GRID_FILL_ID },
          properties: { cellId: scenario.startResponse.ignitionCellId },
        },
      ]);
      act(() => {
        eventHandlers.click?.({
          point: { x: 100, y: 100 },
          lngLat: { lng: -74.49975, lat: 46.20025 },
        });
      });
      await confirmFire(user, await screen.findByRole('dialog', { name: 'Start simulated fire?' }));

      await waitFor(() => expect(startRequestCount).toBe(1));
      expect(requestedSimulations).toEqual([]);
      expect(useAppStore.getState().activeFireSimulationId).toBeNull();
      expect(useAppStore.getState().activeFireIgnitionCellId).toBeNull();
      expect(screen.queryByRole('group', { name: 'Fire legend' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Simulate fire' })).not.toBeInTheDocument();
      expect(panel).toBeInTheDocument();
      expect(await screen.findByText('SIMULATION STARTING', {}, { timeout: 3000 })).toBeVisible();
      expect(
        screen.getByRole('region', { name: 'Simulation status', hidden: true }),
      ).not.toHaveAttribute('data-start-entry');
      const dialog = screen.getByRole('dialog', { name: 'Start simulated fire?' });
      expect(within(dialog).getByRole('button', { name: 'Starting fire...' })).toBeDisabled();
      expect(panel).toBeInTheDocument();

      confirmStart();
      await waitFor(() => {
        expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(initialSnapshot));
        expect(map.setFilter).toHaveBeenLastCalledWith('fire-ignition-cell', [
          '==',
          ['get', 'cellId'],
          scenario.startResponse.ignitionCellId,
        ]);
      });
      await user.click(screen.getByRole('button', { name: 'Simulation details' }));
      expect(await screen.findByText('25.0%')).toBeVisible();
      expect(
        within(screen.getByRole('region', { name: 'Simulation status' })).getByLabelText(
          'Total affected cells',
        ),
      ).toHaveTextContent('1');
      expect(requestBody).toEqual({
        ...scenario.startRequest,
        weatherSelection: {
          temperature: { source: 'custom', valueC: 23.9 },
          humidity: { source: 'custom', valuePercent: 43.5 },
          wind: { source: 'custom', speedKmh: 6, directionDegrees: 120 },
        },
      });
      expect(screen.queryByRole('region', { name: 'Fire simulation' })).not.toBeInTheDocument();
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      const banner = screen.getByRole('region', { name: 'Simulation status' });
      expect(banner).toHaveAttribute('data-start-entry', 'true');
      const bannerEntryClass = banner.className;
      expect(within(banner).getByText('SIMULATION IN PROGRESS')).toBeVisible();
      expect(screen.getByRole('button', { name: 'End simulation' })).toBeEnabled();
      expect(requestedSimulations).toContain(scenario.startResponse.simulationId);
      expect(useAppStore.getState()).toMatchObject({
        activeFireSimulationId: scenario.startResponse.simulationId,
        activeFireIgnitionCellId: scenario.startResponse.ignitionCellId,
        selectedSensorId: 'sensor-1',
        isDetailsOpen: true,
      });
      expect(
        within(screen.getByRole('group', { name: 'Fire legend' })).getByText('Ignition cell'),
      ).toBeVisible();

      map.fitBounds.mockClear();
      map.resize.mockClear();
      snapshot = nextSnapshot;
      await waitFor(
        () => expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(nextSnapshot)),
        { timeout: 3000 },
      );
      expect(await screen.findByText('50.0%')).toBeVisible();
      expect(
        within(screen.getByRole('region', { name: 'Simulation status' })).getByLabelText(
          'Total affected cells',
        ),
      ).toHaveTextContent('2');
      expect(requestedSimulations.length).toBeGreaterThanOrEqual(2);
      expect(requestedSimulations.every((id) => id === scenario.startResponse.simulationId)).toBe(
        true,
      );
      expect(map.fitBounds).not.toHaveBeenCalled();
      expect(map.resize).not.toHaveBeenCalled();
      expect(useAppStore.getState().selectedSensorId).toBe('sensor-1');
      expect(screen.getByRole('region', { name: 'Simulation status' })).toBe(banner);
      expect(banner).toHaveAttribute('data-start-entry', 'true');
      expect(banner).toHaveAttribute('class', bannerEntryClass);
      expect(startRequestCount).toBe(1);
    } finally {
      confirmStart();
      unmount();
      server.close();
    }
  }, 15_000);

  it('renders the active fire snapshot through GeoJSON layer', async () => {
    const snapshots = [scenario.snapshots.initial, scenario.snapshots.firstBurned];
    let fireRequestCount = 0;
    useAppStore.setState({
      activeFireSimulationId: scenario.startResponse.simulationId,
    });
    setLayerVisible('sensors', false);
    stubSensorApiFetch(
      vi.fn().mockImplementation(async (url: string) => {
        if (url.endsWith('/state')) {
          const snapshot = snapshots[Math.min(fireRequestCount, snapshots.length - 1)];
          fireRequestCount += 1;
          return { ok: true, json: async () => snapshot };
        }

        return { ok: true, json: async () => mockSensors };
      }),
    );

    renderWithClient(<SensorMap />);

    await waitFor(() => {
      expect(mockSource.setData).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'FeatureCollection',
          features: [
            expect.objectContaining({
              properties: { cellId: 'example-grid-v1:0:0', state: 'burning' },
            }),
          ],
        }),
      );
    });

    await waitFor(
      () => {
        expect(mockSource.setData).toHaveBeenLastCalledWith(
          expect.objectContaining({
            type: 'FeatureCollection',
            features: expect.arrayContaining([
              expect.objectContaining({
                properties: { cellId: 'example-grid-v1:0:0', state: 'burned' },
              }),
              expect.objectContaining({
                properties: { cellId: 'example-grid-v1:1:0', state: 'burning' },
              }),
            ]),
          }),
        );
      },
      { timeout: 3000 },
    );
    expect(fireRequestCount).toBeGreaterThanOrEqual(2);

    const map = mapInstances[0]!;
    expect(map.addSource).toHaveBeenCalledWith(
      'fire-state',
      expect.objectContaining({
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      }),
    );
    expect(map.addLayer).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'fire-state-cells',
        type: 'fill',
        source: 'fire-state',
        paint: expect.objectContaining({
          'fill-color': [
            'match',
            ['get', 'state'],
            'burning',
            '#ef4444',
            'burned',
            '#57534e',
            '#57534e',
          ],
          'fill-outline-color': [
            'match',
            ['get', 'state'],
            'burning',
            '#991b1b',
            'burned',
            '#292524',
            '#292524',
          ],
        }),
      }),
    );
    expect(map.setLayoutProperty).toHaveBeenCalledWith('fire-state-cells', 'visibility', 'visible');

    act(() => setLayerVisible('fire', false));
    await waitFor(() => {
      expect(map.setLayoutProperty).toHaveBeenCalledWith('fire-state-cells', 'visibility', 'none');
    });
  });

  it('shows the confirmed fire and highlights its ignition cell independently of snapshot order', async () => {
    const snapshot = FireStateResponseSchema.parse({
      ...scenario.snapshots.afterFirstBatch,
      cells: [...scenario.snapshots.afterFirstBatch.cells].reverse(),
    });
    const requestedSimulations: string[] = [];
    const server = startFireStateServer(
      http.get('/api/fires/:simulationId/state', ({ params }) => {
        requestedSimulations.push(String(params.simulationId));
        return HttpResponse.json(snapshot);
      }),
    );
    useAppStore.setState({
      selectedSensorId: 'sensor-1',
      isDetailsOpen: true,
    });
    setLayerVisible('fire', false);
    const { unmount, queryClient } = renderWithClient(<SensorMap />);

    try {
      await screen.findByTestId('sensor-marker-sensor-1');
      expect(requestedSimulations).toEqual([]);
      expect(screen.queryByRole('group', { name: 'Fire legend' })).not.toBeInTheDocument();

      act(() => useAppStore.getState().showStartedFire(scenarioStartResponse));

      await waitFor(() => {
        expect(requestedSimulations).toContain(scenario.startResponse.simulationId);
        expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(snapshot));
      });
      expect(snapshot.cells[0]?.cellId).not.toBe(scenario.startResponse.ignitionCellId);
      const map = mapInstances[0]!;
      expect(map.addLayer).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'fire-ignition-cell',
          type: 'line',
          source: 'fire-state',
          filter: ['==', ['get', 'cellId'], ''],
          paint: { 'line-color': '#facc15', 'line-width': 3 },
        }),
      );
      await waitFor(() =>
        expect(map.setFilter).toHaveBeenLastCalledWith('fire-ignition-cell', [
          '==',
          ['get', 'cellId'],
          scenario.startResponse.ignitionCellId,
        ]),
      );
      const legend = screen.getByRole('group', { name: 'Fire legend' });
      expect(within(legend).getByText('Burning')).toBeVisible();
      expect(within(legend).getByText('Burned')).toBeVisible();
      expect(within(legend).getByText('Ignition cell')).toBeVisible();
      expect(useAppStore.getState()).toMatchObject({
        selectedSensorId: 'sensor-1',
        isDetailsOpen: true,
      });
      expect(usePreferencesStore.getState().layers.fire).toBe(true);

      act(() => setLayerVisible('fire', false));
      expect(map.setLayoutProperty).toHaveBeenCalledWith('fire-state-cells', 'visibility', 'none');
      expect(map.setLayoutProperty).toHaveBeenCalledWith(
        'fire-ignition-cell',
        'visibility',
        'none',
      );
      // The fire section stays so its toggle can turn the layer back on.
      expect(screen.getByRole('group', { name: 'Fire legend' })).toBeVisible();

      map.setLayoutProperty.mockClear();
      act(() => setLayerVisible('fire', true));
      expect(map.setLayoutProperty).toHaveBeenCalledWith(
        'fire-state-cells',
        'visibility',
        'visible',
      );
      expect(map.setLayoutProperty).toHaveBeenCalledWith(
        'fire-ignition-cell',
        'visibility',
        'visible',
      );
      expect(
        within(screen.getByRole('group', { name: 'Fire legend' })).getByText('Ignition cell'),
      ).toBeVisible();
    } finally {
      unmount();
      queryClient.clear();
      server.close();
    }
  });

  it('does not highlight another cell when the confirmed ignition cell is absent', async () => {
    const snapshot = FireStateResponseSchema.parse({
      ...scenario.snapshots.afterFirstBatch,
      cells: scenario.snapshots.afterFirstBatch.cells.filter(
        (cell) => cell.cellId !== scenario.startResponse.ignitionCellId,
      ),
    });
    const server = startFireStateServer(
      http.get('/api/fires/:simulationId/state', () => HttpResponse.json(snapshot)),
    );
    useAppStore.getState().showStartedFire(scenarioStartResponse);
    const { unmount, queryClient } = renderWithClient(<SensorMap />);

    try {
      await waitFor(() =>
        expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(snapshot)),
      );
      const map = mapInstances[0]!;
      expect(map.setFilter).toHaveBeenLastCalledWith('fire-ignition-cell', [
        '==',
        ['get', 'cellId'],
        '',
      ]);
      expect(map.setFilter).not.toHaveBeenCalledWith('fire-ignition-cell', [
        '==',
        ['get', 'cellId'],
        scenario.startResponse.ignitionCellId,
      ]);
      expect(
        within(screen.getByRole('group', { name: 'Fire legend' })).queryByText('Ignition cell'),
      ).not.toBeInTheDocument();
    } finally {
      unmount();
      queryClient.clear();
      server.close();
    }
  });

  it('reports initial loading and an empty snapshot without inventing an ignition feature', async () => {
    let releaseState: (() => void) | undefined;
    const pendingState = new Promise<void>((resolve) => {
      releaseState = resolve;
    });
    const snapshot = FireStateResponseSchema.parse(scenario.snapshots.beforeIgnition);
    const server = startFireStateServer(
      http.get('/api/fires/:simulationId/state', async () => {
        await pendingState;
        return HttpResponse.json(snapshot);
      }),
    );
    useAppStore.getState().showStartedFire(scenarioStartResponse);
    const { unmount, queryClient } = renderWithClient(<SensorMap />);

    try {
      expect(await screen.findByText('Loading fire state...')).toBeVisible();
      expect(screen.queryByText('Ignition cell')).not.toBeInTheDocument();
      releaseState?.();

      expect(await screen.findByText('No fire cells are available.')).toBeVisible();
      expect(screen.queryByText('Loading fire state...')).not.toBeInTheDocument();
      expect(mockSource.setData).toHaveBeenLastCalledWith({
        type: 'FeatureCollection',
        features: [],
      });
      expect(mapInstances[0]!.setFilter).toHaveBeenLastCalledWith('fire-ignition-cell', [
        '==',
        ['get', 'cellId'],
        '',
      ]);
      expect(screen.queryByText('Ignition cell')).not.toBeInTheDocument();
    } finally {
      releaseState?.();
      unmount();
      queryClient.clear();
      server.close();
    }
  });

  it('reports an initial state loading error without displaying an ignition highlight', async () => {
    const user = userEvent.setup();
    let available = false;
    let releaseRetry!: () => void;
    const retryResponse = new Promise<void>((resolve) => {
      releaseRetry = resolve;
    });
    const server = startFireStateServer(
      http.get('/api/fires/:simulationId/state', async () => {
        if (available) {
          await retryResponse;
          return HttpResponse.json(scenario.snapshots.initial);
        }
        return HttpResponse.json(
          { error: { code: 'INTERNAL_ERROR', message: 'Unavailable' } },
          { status: 503 },
        );
      }),
    );
    useAppStore.getState().showStartedFire(scenarioStartResponse);
    const { unmount, queryClient } = renderWithClient(<SensorMap />);

    try {
      expect(await screen.findByRole('alert', {}, { timeout: 3500 })).toHaveTextContent(
        'Fire state could not be loaded.',
      );
      expect(screen.queryByText('Ignition cell')).not.toBeInTheDocument();
      expect(mapInstances[0]!.setFilter).toHaveBeenLastCalledWith('fire-ignition-cell', [
        '==',
        ['get', 'cellId'],
        '',
      ]);
      available = true;
      const retry = screen.getByRole('button', { name: 'Retry fire updates' });
      await user.click(retry);
      expect(retry).toBeDisabled();
      expect(retry).toHaveAttribute('aria-busy', 'true');
      expect(screen.getAllByRole('alert')).toHaveLength(1);
      expect(screen.queryByText('Loading fire state...')).not.toBeInTheDocument();
      releaseRetry();
      await waitFor(() =>
        expect(screen.queryByText('Fire state could not be loaded.')).not.toBeInTheDocument(),
      );
      expect(await screen.findByText('Ignition cell')).toBeVisible();
    } finally {
      releaseRetry();
      unmount();
      queryClient.clear();
      server.close();
    }
  });

  it('shows a single recoverable update error while retaining the last snapshot', async () => {
    const user = userEvent.setup();
    let unavailable = false;
    let failedReads = 0;
    const snapshot = FireStateResponseSchema.parse(scenario.snapshots.initial);
    const server = startFireStateServer(
      http.get('/api/fires/:simulationId/state', () => {
        if (unavailable) {
          failedReads += 1;
          return HttpResponse.json(
            { error: { code: 'INTERNAL_ERROR', message: 'Unavailable' } },
            { status: 503 },
          );
        }
        return HttpResponse.json(snapshot);
      }),
    );
    useAppStore.getState().showStartedFire(scenarioStartResponse);
    const { unmount, queryClient } = renderWithClient(<SensorMap />);
    try {
      await waitFor(() =>
        expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(snapshot)),
      );
      unavailable = true;
      await act(() =>
        queryClient.invalidateQueries({ queryKey: ['fires', 'state', snapshot.simulationId] }),
      );
      const error = await screen.findByRole('alert');
      expect(error).toHaveTextContent(
        'Fire updates are paused. The last received state is still displayed.',
      );
      expect(screen.getAllByRole('alert')).toHaveLength(1);
      expect(failedReads).toBe(3);
      expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(snapshot));
      unavailable = false;
      await user.click(screen.getByRole('button', { name: 'Retry fire updates' }));
      await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
      expect(useAppStore.getState().activeFireSimulationId).toBe(snapshot.simulationId);
      expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(snapshot));
    } finally {
      unmount();
      queryClient.clear();
      server.close();
    }
  });

  it('updates burning cells to burned without adding newly ignited cells', async () => {
    const snapshots = [
      FireStateResponseSchema.parse(scenario.snapshots.afterSecondBatch),
      FireStateResponseSchema.parse(scenario.snapshots.secondBurned),
    ];
    expect(snapshots[0]?.cells.map(({ cellId }) => cellId)).toEqual(
      snapshots[1]?.cells.map(({ cellId }) => cellId),
    );

    let fireRequestCount = 0;
    useAppStore.setState({
      activeFireSimulationId: scenario.startResponse.simulationId,
    });
    setLayerVisible('sensors', false);
    stubSensorApiFetch(
      vi.fn().mockImplementation(async (url: string) => {
        if (url.endsWith('/state')) {
          const snapshot = snapshots[Math.min(fireRequestCount, snapshots.length - 1)];
          fireRequestCount += 1;
          return { ok: true, json: async () => snapshot };
        }

        return { ok: true, json: async () => mockSensors };
      }),
    );

    renderWithClient(<SensorMap />);

    await waitFor(() => {
      expect(mockSource.setData).toHaveBeenCalledWith(toFireGeoJson(snapshots[0]!));
    });
    await waitFor(
      () => {
        expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(snapshots[1]!));
      },
      { timeout: 3000 },
    );
    expect(fireRequestCount).toBeGreaterThanOrEqual(2);
  });

  it('keeps the last fire snapshot through failed polls and resynchronizes after recovery', async () => {
    const snapshots = [
      FireStateResponseSchema.parse(scenario.snapshots.initial),
      FireStateResponseSchema.parse(scenario.snapshots.firstBurned),
    ];
    let fireRequestCount = 0;
    let failedPollCount = 0;
    useAppStore.setState({
      activeFireSimulationId: scenario.startResponse.simulationId,
    });
    setLayerVisible('sensors', false);
    stubSensorApiFetch(
      vi.fn().mockImplementation(async (url: string) => {
        if (url.endsWith('/state')) {
          fireRequestCount += 1;

          if (fireRequestCount === 1) {
            return { ok: true, json: async () => snapshots[0] };
          }

          if (fireRequestCount <= 3) {
            failedPollCount += 1;
            return {
              ok: false,
              status: 503,
              json: async () => ({
                error: { code: 'SERVICE_UNAVAILABLE', message: 'Temporarily unavailable.' },
              }),
            };
          }

          return { ok: true, json: async () => snapshots[1] };
        }

        return { ok: true, json: async () => mockSensors };
      }),
    );

    renderWithClient(<SensorMap />);

    await waitFor(() => {
      expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(snapshots[0]!));
    });
    await waitFor(() => expect(failedPollCount).toBe(2), { timeout: 3500 });
    expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(snapshots[0]!));

    await waitFor(
      () => {
        expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(snapshots[1]!));
      },
      { timeout: 4000 },
    );
    expect(fireRequestCount).toBeGreaterThanOrEqual(4);
  });

  it('ignores a delayed response from the previously active simulation', async () => {
    const firstSimulationId = scenario.startResponse.simulationId;
    const secondSimulationId = '550e8400-e29b-41d4-a716-446655440001';
    const firstSnapshot = FireStateResponseSchema.parse(scenario.snapshots.initial);
    const secondSnapshot = FireStateResponseSchema.parse({
      ...scenario.snapshots.firstBurned,
      simulationId: secondSimulationId,
    });
    let firstSimulationRequestCount = 0;
    let resolveDelayedResponse:
      ((response: { ok: boolean; json: () => Promise<unknown> }) => void) | undefined;
    useAppStore.setState({
      activeFireSimulationId: firstSimulationId,
    });
    setLayerVisible('sensors', false);
    stubSensorApiFetch(
      vi.fn().mockImplementation(async (url: string) => {
        if (url.includes(`/api/fires/${firstSimulationId}/state`)) {
          firstSimulationRequestCount += 1;

          if (firstSimulationRequestCount === 1) {
            return { ok: true, json: async () => firstSnapshot };
          }

          return new Promise((resolve) => {
            resolveDelayedResponse = resolve;
          });
        }

        if (url.includes(`/api/fires/${secondSimulationId}/state`)) {
          return { ok: true, json: async () => secondSnapshot };
        }

        return { ok: true, json: async () => mockSensors };
      }),
    );

    renderWithClient(<SensorMap />);

    await waitFor(() => {
      expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(firstSnapshot));
    });
    await waitFor(() => expect(resolveDelayedResponse).toBeDefined(), { timeout: 2500 });

    act(() => useAppStore.getState().setActiveFireSimulationId(secondSimulationId));
    await waitFor(() => {
      expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(secondSnapshot));
    });

    await act(async () => {
      resolveDelayedResponse?.({ ok: true, json: async () => firstSnapshot });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(secondSnapshot));
  });

  it('shows sensor details on hover without selecting the sensor', async () => {
    const user = userEvent.setup();
    const fetchMock = mockSensorApiFetch();
    stubSensorApiFetch(fetchMock);

    renderWithClient(<SensorMap />);
    const marker = await screen.findByTestId('sensor-marker-sensor-1');

    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/sensors/sensor-1/telemetry/latest',
      expect.anything(),
    );
    await user.hover(marker);

    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveAttribute('data-side', 'top');
    expect(tooltip).toHaveTextContent('SN-01');
    // Compact preview: identity and state, then the latest readings.
    expect(tooltip).toHaveTextContent('SN-01');
    expect(tooltip).toHaveTextContent('active');
    expect(tooltip).toHaveTextContent('TEMP 22.3°C');
    expect(tooltip).toHaveTextContent('RH 55%');
    expect(tooltip).toHaveTextContent('PM2.5 0.0');
    expect(tooltip).toHaveTextContent('WIND 7 km/h');
    expect(tooltip).toHaveTextContent('BATT 88%');
    expect(within(tooltip).queryByRole('button')).not.toBeInTheDocument();
    expect(useAppStore.getState().selectedSensorId).toBeNull();

    await user.unhover(marker);
    await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument());
  });

  it('locates a sensor: zooms in, centres on it and pulses its marker', async () => {
    stubSensorApiFetch(mockSensorApiFetch());
    renderWithClient(<SensorMap />);
    const marker = await screen.findByTestId('sensor-marker-sensor-1');
    const map = mapInstances[0]!;
    // Fake timers only after the marker is found: findBy* polls with real timers.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      act(() => useAppStore.getState().focusSensor('sensor-1'));

      expect(map.easeTo).toHaveBeenLastCalledWith({ center: [-74.5, 46.2], zoom: 15 });
      expect(within(marker).getByTestId('locate-pulse')).toBeInTheDocument();

      act(() => vi.advanceTimersByTime(1600));
      expect(within(marker).queryByTestId('locate-pulse')).not.toBeInTheDocument();

      // Never zooms out an operator who is already closer.
      map.getZoom.mockReturnValue(17);
      act(() => useAppStore.getState().focusSensor('sensor-1'));
      expect(map.easeTo).toHaveBeenLastCalledWith({ center: [-74.5, 46.2], zoom: 17 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not move the map when a sensor is only selected', async () => {
    stubSensorApiFetch(mockSensorApiFetch());
    renderWithClient(<SensorMap />);
    await screen.findByTestId('sensor-marker-sensor-1');
    const map = mapInstances[0]!;

    act(() => useAppStore.getState().setSelectedSensorId('sensor-2'));

    expect(map.easeTo).not.toHaveBeenCalled();
    expect(map.fitBounds).toHaveBeenCalledTimes(0);
  });

  it('turns an activated sensor marker back to its active colour', async () => {
    const user = userEvent.setup();
    let sensors = mockSensors;
    stubSensorApiFetch(
      vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST' && url.endsWith('/sensor-2/activate')) {
          sensors = sensors.map((sensor) =>
            sensor.id === 'sensor-2' ? { ...sensor, disabledAt: null } : sensor,
          );
          return { ok: true, json: async () => sensors[1] };
        }
        if (url.endsWith('/fires/current'))
          return { ok: true, json: async () => ({ status: 'idle' }) };
        if (url.endsWith('/telemetry/latest'))
          return { ok: true, json: async () => mockLatestTelemetry };
        if (url.includes('/telemetry/history')) {
          return {
            ok: true,
            json: async () => ({
              from: '2026-01-01T00:00:00.000Z',
              to: '2026-01-01T01:00:00.000Z',
              items: [],
              totalReadings: 0,
              downsampled: false,
            }),
          };
        }
        if (url.endsWith('/api/sensors/sensor-2'))
          return { ok: true, json: async () => sensors[1] };
        if (url.endsWith('/api/sensors')) return { ok: true, json: async () => sensors };
        if (url.endsWith('/alerts')) return { ok: true, json: async () => [] };
        if (url.endsWith('/weather/current')) {
          return {
            ok: true,
            json: async () => ({
              observedAt: '2026-01-01T00:00:00.000Z',
              temperature: 20,
              humidity: 50,
              windSpeed: 5,
              windDirection: 90,
            }),
          };
        }
        return { ok: true, json: async () => ({ status: 'ok' }) };
      }),
    );
    useAppStore.setState({ selectedSensorId: 'sensor-2' });

    render(<App />);
    const marker = await screen.findByTestId('sensor-marker-sensor-2');
    await waitFor(() =>
      expect(marker.querySelector('[data-status]')).toHaveAttribute('data-status', 'inactive'),
    );

    await user.click(await screen.findByRole('button', { name: 'Activate sensor' }));

    await waitFor(() =>
      expect(marker.querySelector('[data-status]')).toHaveAttribute('data-status', 'active'),
    );
    expect(marker.querySelector('[data-status]')).toHaveClass('bg-emerald-600');
    expect(marker.querySelector('[data-status]')).not.toHaveClass('bg-zinc-400');
  });

  it('shows open alerts in the preview and tints the values they are about', async () => {
    const user = userEvent.setup();
    stubSensorApiFetch(
      mockSensorApiFetch(mockSensors, undefined, [
        mockAlert('sensor-1', 'temperature_rise', 'warning'),
        mockAlert('sensor-1', 'smoke_high', 'critical'),
      ]),
    );

    renderWithClient(<SensorMap />);
    await user.hover(await screen.findByTestId('sensor-marker-sensor-1'));

    const tooltip = await screen.findByRole('tooltip');
    await waitFor(() => expect(tooltip).toHaveTextContent('▲2 CRITICAL'));
    expect(within(tooltip).getByText('22.3°C')).toHaveClass('text-orange-500');
    expect(within(tooltip).getByText('0.0')).toHaveClass('text-red-500');
    expect(within(tooltip).getByText('55%')).not.toHaveClass('text-red-500');
  });

  it('shows a disabled sensor as inactive, without actions in its tooltip', async () => {
    const user = userEvent.setup();
    stubSensorApiFetch(
      mockSensorApiFetch([
        { ...mockSensors[0], disabledAt: '2026-01-01T00:00:00.000Z' },
        mockSensors[1],
      ]),
    );

    renderWithClient(<SensorMap />);
    const marker = await screen.findByTestId('sensor-marker-sensor-1');

    expect(marker.querySelector('[data-status]')).toHaveAttribute('data-status', 'inactive');
    expect(marker.querySelector('[data-status]')).toHaveClass('bg-zinc-400');
    await user.hover(marker);
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent('inactive');
    expect(tooltip).toHaveTextContent('Excluded from fire alert analysis.');
    // Actions live in the sensor details panel.
    expect(within(tooltip).queryByRole('button')).not.toBeInTheDocument();
  });

  it('updates a marker when the sensor is deactivated elsewhere', async () => {
    const fetchMock = mockSensorApiFetch();
    stubSensorApiFetch(fetchMock);

    const { queryClient } = renderWithClient(<SensorMap />);
    const marker = await screen.findByTestId('sensor-marker-sensor-1');
    expect(marker.querySelector('[data-status]')).toHaveAttribute('data-status', 'active');

    act(() =>
      queryClient.setQueryData(
        ['sensors', 'list'],
        [{ ...mockSensors[0], disabledAt: '2026-10-26T20:00:00.000Z' }, mockSensors[1]],
      ),
    );

    await waitFor(() =>
      expect(marker.querySelector('[data-status]')).toHaveAttribute('data-status', 'inactive'),
    );
  });

  it('colors an active sensor by its highest alert severity', async () => {
    stubSensorApiFetch(
      mockSensorApiFetch(mockSensors, undefined, [
        mockAlert('sensor-1', 'temperature_rise', 'info'),
        mockAlert('sensor-1', 'smoke_high', 'critical'),
      ]),
    );

    renderWithClient(<SensorMap />);
    const marker = await screen.findByTestId('sensor-marker-sensor-1');

    await waitFor(() => expect(marker.querySelector('[data-status]')).toHaveClass('bg-red-600'));
    expect(marker.querySelector('[data-status]')).not.toHaveClass('bg-emerald-600');
  });

  it('displays fire simulation and sensor alerts together while preserving selections', async () => {
    useAppStore.setState({ selectedSensorId: 'sensor-1', selectedAlertId: 'selected-alert' });
    const snapshot = FireStateResponseSchema.parse(scenario.snapshots.initial);
    const server = startFireStateServer(
      http.get('/api/fires/:simulationId/state', () => HttpResponse.json(snapshot)),
      http.get('/api/fires/current', () =>
        HttpResponse.json({ status: 'active', fire: scenario.startResponse }),
      ),
    );
    server.use(
      http.get('/api/alerts', () =>
        HttpResponse.json([mockAlert('sensor-1', 'smoke_high', 'critical')]),
      ),
    );
    const { unmount, queryClient } = renderWithClient(<SensorMap />);
    try {
      expect(await screen.findByText('SIMULATION IN PROGRESS')).toBeVisible();
      const marker = await screen.findByTestId('sensor-marker-sensor-1');
      await waitFor(() => expect(marker.querySelector('[data-status]')).toHaveClass('bg-red-600'));
      await waitFor(() =>
        expect(mockSource.setData).toHaveBeenLastCalledWith(toFireGeoJson(snapshot)),
      );
      expect(useAppStore.getState()).toMatchObject({
        selectedSensorId: 'sensor-1',
        selectedAlertId: 'selected-alert',
        activeFireSimulationId: scenario.startResponse.simulationId,
        activeFireIgnitionCellId: scenario.startResponse.ignitionCellId,
      });
    } finally {
      unmount();
      queryClient.clear();
      server.close();
    }
  });

  it('keeps a disabled sensor grey even when it has an alert', async () => {
    stubSensorApiFetch(
      mockSensorApiFetch(mockSensors, undefined, [mockAlert('sensor-2', 'smoke_high', 'critical')]),
    );

    renderWithClient(<SensorMap />);
    const marker = await screen.findByTestId('sensor-marker-sensor-2');

    expect(marker.querySelector('[data-status]')).toHaveClass('bg-zinc-400');
    expect(marker.querySelector('[data-status]')).not.toHaveClass('bg-red-600');
  });

  it('highlights and centers on the sensor of the opened alert', async () => {
    stubSensorApiFetch(
      mockSensorApiFetch(mockSensors, undefined, [mockAlert('sensor-1', 'smoke_high', 'critical')]),
    );
    useAppStore.setState({ selectedAlertId: 'alert-sensor-1-smoke_high' });

    renderWithClient(<SensorMap />);
    const marker = await screen.findByTestId('sensor-marker-sensor-1');

    const highlight = await within(marker).findByTestId('alert-highlight');
    expect(highlight).toHaveClass('bg-red-600');
    expect(
      within(screen.getByTestId('sensor-marker-sensor-2')).queryByTestId('alert-highlight'),
    ).toBeNull();
    await waitFor(() =>
      expect(mapInstances[0]!.easeTo).toHaveBeenCalledWith({ center: [-74.5, 46.2] }),
    );
  });

  it('does not highlight any sensor when no alert is opened', async () => {
    stubSensorApiFetch(
      mockSensorApiFetch(mockSensors, undefined, [mockAlert('sensor-1', 'smoke_high', 'critical')]),
    );

    renderWithClient(<SensorMap />);
    await screen.findByTestId('sensor-marker-sensor-1');

    expect(screen.queryByTestId('alert-highlight')).toBeNull();
    expect(mapInstances[0]!.easeTo).not.toHaveBeenCalled();
  });

  it('refreshes tooltip telemetry automatically without replacing the marker', async () => {
    const user = userEvent.setup();
    let telemetryRequestCount = 0;
    const fetchMock = vi.fn().mockImplementation(async (url: string) => ({
      ok: true,
      json: async () => {
        if (!url.endsWith('/telemetry/latest')) return [mockSensors[1]];
        telemetryRequestCount += 1;
        return {
          ...mockLatestTelemetry,
          sensorId: mockSensors[1].id,
          temperature: telemetryRequestCount === 1 ? 22.3 : 23.1,
        };
      },
    }));
    stubSensorApiFetch(fetchMock);

    renderWithClient(<SensorMap />);
    const marker = await screen.findByTestId('sensor-marker-sensor-2');

    await user.hover(marker);

    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent('inactive');
    expect(tooltip).toHaveTextContent('TEMP 22.3°C');

    await waitFor(() => expect(tooltip).toHaveTextContent('TEMP 23.1°C'), {
      timeout: 3000,
    });

    expect(screen.getByTestId('sensor-marker-sensor-2')).toBe(marker);
    expect(tooltip).toBeInTheDocument();
  });

  it('shows placeholders for a sensor without telemetry', async () => {
    const user = userEvent.setup();
    stubSensorApiFetch(
      vi.fn().mockImplementation(async (url: string) => ({
        ok: url.endsWith('/telemetry/latest') ? false : true,
        status: url.endsWith('/telemetry/latest') ? 404 : 200,
        json: async () =>
          url.endsWith('/telemetry/latest')
            ? { error: { code: 'TELEMETRY_NOT_FOUND', message: 'No telemetry found' } }
            : mockSensors,
      })),
    );

    renderWithClient(<SensorMap />);
    const marker = await screen.findByTestId('sensor-marker-sensor-2');

    await user.hover(marker);

    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent('inactive');
    expect(tooltip).toHaveTextContent('BATT —');
    expect(tooltip).toHaveTextContent('TEMP —');
    expect(tooltip).toHaveTextContent('RH —');
    expect(tooltip).not.toHaveTextContent('No telemetry recorded');
    expect(useAppStore.getState().selectedSensorId).toBeNull();
  });

  it('removes DOM markers when the sensors layer is hidden', async () => {
    stubSensorApiFetch(
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockSensors,
      }),
    );

    renderWithClient(<SensorMap />);

    await waitFor(() => {
      expect(screen.getByTestId('sensor-marker-sensor-1')).toBeInTheDocument();
    });

    act(() => {
      setLayerVisible('sensors', false);
    });

    await waitFor(() => {
      expect(screen.queryByTestId('sensor-marker-sensor-1')).not.toBeInTheDocument();
    });
  });

  it('handles WebGL disabled gracefully', async () => {
    Object.defineProperty(window, 'WebGLRenderingContext', {
      value: undefined,
      writable: true,
      configurable: true,
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

    stubSensorApiFetch(
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockSensors,
      }),
    );

    const { unmount } = renderWithClient(<SensorMap />);
    expect(screen.getByTestId('sensor-map-canvas')).toBeInTheDocument();
    unmount();
  });

  it('affiche un message si le fond de carte ne charge pas', async () => {
    stubSensorApiFetch(mockSensorApiFetch());

    renderWithClient(<SensorMap />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    act(() => {
      eventHandlers['error']?.({ error: new Error('tuile pas chargée') });
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(/base map/i);
  });

  it('enlève le message quand le fond de carte revient', async () => {
    stubSensorApiFetch(mockSensorApiFetch());

    renderWithClient(<SensorMap />);

    act(() => {
      eventHandlers['error']?.({ error: new Error('tuile pas chargée') });
    });
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    act(() => {
      eventHandlers['sourcedata']?.({ sourceId: 'osm', tile: {} });
    });

    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  it('outlines the monitored area with a thin neutral dashed line, without corner dots', () => {
    stubSensorApiFetch(vi.fn().mockResolvedValue({ ok: true, json: async () => mockSensors }));

    renderWithClient(<SensorMap />);

    const map = mapInstances[0]!;
    expect(map.addLayer).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'monitored-area-line',
        type: 'line',
        paint: { 'line-color': '#334155', 'line-width': 1.5, 'line-dasharray': [4, 3] },
      }),
    );
    expect(map.addLayer).not.toHaveBeenCalledWith(
      expect.objectContaining({ id: 'monitored-area-corners' }),
    );
  });

  it('keeps the same readable basemap when the theme changes', async () => {
    stubSensorApiFetch(vi.fn().mockResolvedValue({ ok: true, json: async () => mockSensors }));
    renderWithClient(<SensorMap />);
    await screen.findByTestId('sensor-marker-sensor-1');

    act(() => usePreferencesStore.getState().setTheme('light'));

    expect(mapInstances[0]!.setStyle).not.toHaveBeenCalled();
  });

  it('switches the map style from the Layers panel, keeps overlays and remembers the choice', async () => {
    stubSensorApiFetch(vi.fn().mockResolvedValue({ ok: true, json: async () => mockSensors }));
    const user = userEvent.setup();
    renderWithClient(<SensorMap />);
    await screen.findByTestId('sensor-marker-sensor-1');
    const map = mapInstances[0]!;

    const picker = screen.getByRole('group', { name: 'Map style' });
    expect(within(picker).getByRole('button', { name: 'Topo' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(within(picker).getByRole('button', { name: 'Satellite' }));

    expect(usePreferencesStore.getState().basemap).toBe('satellite');
    expect(map.setStyle).toHaveBeenCalledOnce();
    const [style, options] = map.setStyle.mock.calls[0]!;
    expect(Object.keys(style.sources)).toEqual(['esri-world-imagery']);
    const transformed = options.transformStyle(
      {
        version: 8,
        sources: { 'fire-state': { type: 'geojson', data: {} } },
        layers: [{ id: 'fire-state-cells', type: 'fill', source: 'fire-state' }],
      },
      style,
    );
    expect(transformed.layers.map((layer: { id: string }) => layer.id)).toEqual([
      'esri-world-imagery',
      'fire-state-cells',
    ]);
  });
});
