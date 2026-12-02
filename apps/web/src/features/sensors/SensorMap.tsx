import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { useShallow } from 'zustand/react/shallow';
import { createPortal } from 'react-dom';
import {
  Map,
  NavigationControl,
  Marker,
  setWorkerUrl,
  GeoJSONSource,
  type IControl,
} from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Info } from 'lucide-react';
import { useIsMutating, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Alert, AlertSeverity, AlertType, FireStartResponse, Sensor } from '@spyro/contracts';
import { api } from '@/api';
import {
  highestSeverityBySensor,
  SEVERITY_BG_CLASSES,
  SEVERITY_RANK,
} from '@/features/alerts/severity';
import {
  SENSOR_MARKER_OUTLINE,
  SENSOR_STATE_BG_CLASSES,
  sensorState,
  type SensorState,
} from './sensor-state';
import { useAppStore } from '@/store/app-store';
import { usePreferencesStore } from '@/store/preferences-store';
import { MapLegend, type SensorStateCounts } from '@/features/map/MapLegend';
import { basemapStyle, keepOverlays, ZONE_LINE_COLOR } from '@/features/map/basemap';
import {
  MAP_VISIBLE_AREA,
  NO_INSET,
  publishInset,
  sameInset,
  visibleInset,
  type MapInset,
} from '@/features/map/visible-area';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  FireSimulationBanner,
  type FireSimulationStatus,
} from '@/features/fires/FireSimulationBanner';
import { FireSimulationControls } from '@/features/fires/FireSimulationControls';
import { EMPTY_FIRE_GEOJSON, toFireGeoJson } from '@/features/fires/fire-state-to-geojson';

type SensorMapMarker = {
  sensor: Sensor;
  element: HTMLElement;
};

// Map control that frames the monitored area again, styled like the built-in buttons.
export class RecentreControl implements IControl {
  private container: HTMLElement | null = null;

  constructor(private readonly recentre: () => void) {}

  onAdd(): HTMLElement {
    const container = document.createElement('div');
    container.className = 'maplibregl-ctrl maplibregl-ctrl-group';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'maplibregl-ctrl-recentre';
    button.title = 'Recentre on monitored area';
    button.setAttribute('aria-label', 'Recentre on monitored area');
    // Lucide "scan" icon: uses currentColor, so it follows the theme without filters.
    button.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/></svg>';
    button.addEventListener('click', this.recentre);
    container.append(button);
    this.container = container;
    return container;
  }

  onRemove(): void {
    this.container?.remove();
    this.container = null;
  }
}

// MapLibre 6 resolves its worker relative to its own module URL, which breaks once
// Vite pre-bundles it, so we hand it a worker URL that Vite bundles itself.
setWorkerUrl(maplibreWorkerUrl);

const MONITORED_VIEW_BOUNDS: [[number, number], [number, number]] = [
  [-74.535, 46.175],
  [-74.465, 46.225],
];
const MAP_FRAME_PADDING = { top: 25, right: 25, bottom: 25, left: 25 };
// Street level: individual sensors and nearby roads are distinguishable.
const LOCATE_ZOOM = 15;
const LOCATE_PULSE_MS = 1600;
const MONITORED_AREA_LAYER_IDS = ['monitored-area-line'] as const;
const GRID_OUTLINE_SOURCE_ID = 'monitored-area-outline';
const FIRE_STATE_SOURCE_ID = 'fire-state';
const FIRE_STATE_LAYER_ID = 'fire-state-cells';
const FIRE_IGNITION_LAYER_ID = 'fire-ignition-cell';

// Text colour of a value that an open alert is about (shows *why* the sensor alerts).
const SEVERITY_TEXT_CLASSES: Record<AlertSeverity, string> = {
  info: 'text-yellow-500',
  warning: 'text-orange-500',
  critical: 'text-red-500',
};

const ALERT_METRIC: Record<AlertType, 'temperature' | 'humidity' | 'smoke'> = {
  temperature_rise: 'temperature',
  humidity_drop: 'humidity',
  smoke_high: 'smoke',
};

function PreviewValue({
  label,
  value,
  severity,
}: {
  label: string;
  value: string;
  severity?: AlertSeverity;
}) {
  return (
    <span className="whitespace-nowrap">
      <span className="text-muted-foreground">{label}</span>{' '}
      <span className={severity ? `font-semibold ${SEVERITY_TEXT_CLASSES[severity]}` : ''}>
        {value}
      </span>
    </span>
  );
}

// Compact read-only preview: who, state, alerts, and the latest readings on two lines.
// Actions live in the sensor details panel.
function SensorTooltipContent({
  sensor,
  alerts,
  isOpen,
}: {
  sensor: Sensor;
  alerts: Alert[];
  isOpen: boolean;
}) {
  const { data: telemetry } = useQuery({
    ...api.sensors.latestTelemetry(sensor.id, isOpen),
    refetchInterval: isOpen ? 1000 : false,
    retry: false,
  });
  const isActive = sensor.disabledAt === null;
  const worst = highestSeverityBySensor(alerts).get(sensor.id);
  const alertSeverity = (metric: 'temperature' | 'humidity' | 'smoke') =>
    isActive
      ? alerts
          .filter((alert) => ALERT_METRIC[alert.type] === metric)
          .reduce<AlertSeverity | undefined>(
            (current, alert) =>
              !current || SEVERITY_RANK[alert.severity] > SEVERITY_RANK[current]
                ? alert.severity
                : current,
            undefined,
          )
      : undefined;
  const format = (value: number | null | undefined, digits: number, unit = '') =>
    value == null ? '—' : `${value.toFixed(digits)}${unit}`;

  return (
    <div className="space-y-1 text-xs">
      <div className="flex items-center gap-2 whitespace-nowrap">
        <span className="font-semibold">{sensor.code}</span>
        <span className="rounded-sm border px-1 text-[10px] tracking-wider uppercase">
          {isActive ? 'active' : 'inactive'}
        </span>
        {isActive && worst && (
          <span className={`ml-auto font-semibold ${SEVERITY_TEXT_CLASSES[worst]}`}>
            ▲{alerts.length} {worst.toUpperCase()}
          </span>
        )}
      </div>
      <div className={`flex flex-wrap gap-x-3 gap-y-0.5 ${isActive ? '' : 'opacity-60'}`}>
        <PreviewValue
          label="TEMP"
          value={format(telemetry?.temperature, 1, '°C')}
          severity={alertSeverity('temperature')}
        />
        <PreviewValue
          label="RH"
          value={format(telemetry?.humidity, 0, '%')}
          severity={alertSeverity('humidity')}
        />
        <PreviewValue
          label="PM2.5"
          value={format(telemetry?.smoke, 1)}
          severity={alertSeverity('smoke')}
        />
        <PreviewValue label="WIND" value={format(telemetry?.windSpeed, 0, ' km/h')} />
        <PreviewValue label="BATT" value={telemetry ? `${telemetry.battery}%` : '—'} />
      </div>
      {!isActive && (
        <p className="flex gap-1.5 text-muted-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>Excluded from fire alert analysis.</span>
        </p>
      )}
    </div>
  );
}

const NO_ALERTS: Alert[] = [];

type SensorMarkerProps = {
  sensor: Sensor;
  state: SensorState;
  alerts: Alert[];
  isSelected: boolean;
  isHovered: boolean;
  isPulsing: boolean;
  highlightSeverity: AlertSeverity | undefined;
  isTooltipOpen: boolean;
  isSelectingFire: boolean;
  onTooltipOpenChange: (sensorId: string, open: boolean) => void;
  onSelect: (sensorId: string | null) => void;
};

// Memoized: the map re-renders on every poll, but only the markers whose props
// changed (state, selection, hover, tooltip) are rendered again.
const SensorMarker = memo(function SensorMarker({
  sensor,
  state,
  alerts,
  isSelected,
  isHovered,
  isPulsing,
  highlightSeverity,
  isTooltipOpen,
  isSelectingFire,
  onTooltipOpenChange,
  onSelect,
}: SensorMarkerProps) {
  return (
    <Tooltip
      // Read-only preview: it closes as soon as the pointer leaves the marker, so a
      // sensor just above another one can be reached without the preview in the way.
      disableHoverablePopup
      open={isTooltipOpen}
      onOpenChange={(open) => onTooltipOpenChange(sensor.id, open)}
    >
      <TooltipTrigger
        type="button"
        disabled={isSelectingFire}
        aria-disabled={isSelectingFire}
        tabIndex={isSelectingFire ? -1 : 0}
        data-testid={`sensor-marker-${sensor.id}`}
        aria-label={`${sensor.code}, ${sensor.disabledAt === null ? 'active' : 'inactive'}`}
        className="group relative flex cursor-pointer items-center justify-center border-0 bg-transparent p-0"
        style={{ width: isSelected ? 26 : 18, height: isSelected ? 26 : 18 }}
        onClick={(event) => {
          event.stopPropagation();
          if (isSelectingFire) return;
          const currentSelectedId = useAppStore.getState().selectedSensorId;
          onSelect(currentSelectedId === sensor.id ? null : sensor.id);
        }}
      >
        {isSelected && (
          <span className="absolute inset-0 rounded-full bg-primary/50 animate-ping" />
        )}
        {isPulsing && (
          <span
            data-testid="locate-pulse"
            className="absolute -inset-3 rounded-full border-2 border-primary animate-ping"
          />
        )}
        {highlightSeverity && (
          <span
            data-testid="alert-highlight"
            className={`absolute -inset-1.5 rounded-full opacity-60 animate-ping ${SEVERITY_BG_CLASSES[highlightSeverity]}`}
          />
        )}
        <span
          data-status={sensor.disabledAt === null ? 'active' : 'inactive'}
          className={`relative h-full w-full rounded-full ${SENSOR_MARKER_OUTLINE} shadow-md transition-transform group-hover:scale-125 ring-offset-1 ${SENSOR_STATE_BG_CLASSES[state]} ${isSelected ? 'ring-2 ring-primary' : ''} ${
            isHovered ? 'scale-150 ring-2 ring-foreground' : ''
          }`}
        />
      </TooltipTrigger>
      <TooltipContent
        side="top"
        sideOffset={8}
        className="block w-max max-w-[22rem]"
        role="tooltip"
      >
        <SensorTooltipContent sensor={sensor} alerts={alerts} isOpen={isTooltipOpen} />
      </TooltipContent>
    </Tooltip>
  );
});

export function SensorMap({
  onFireStarted,
  viewportRef,
}: {
  onFireStarted?: (response: FireStartResponse) => void;
  // The part of the map left uncovered by floating panels; the whole map when omitted.
  viewportRef?: RefObject<HTMLElement | null>;
} = {}) {
  const mapAreaRef = useRef<HTMLDivElement>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapLayoutRef = useRef<{
    map: Map;
    width: number;
    height: number;
    inset: MapInset;
  } | null>(null);
  const mapInstanceRef = useRef<Map | null>(null);
  const markersRef = useRef(new globalThis.Map<string, Marker>());
  const [markerElements, setMarkerElements] = useState<SensorMapMarker[]>([]);
  const [openTooltipSensorId, setOpenTooltipSensorId] = useState<string | null>(null);
  const [basemapError, setBasemapError] = useState(false);
  const [loadedMap, setLoadedMap] = useState<Map | null>(null);
  const [isSelectingFire, setIsSelectingFire] = useState(false);
  const [locallyStartedSimulationId, setLocallyStartedSimulationId] = useState<string | null>(null);
  const [endTargetId, setEndTargetId] = useState<string | null>(null);
  const isFireCommandPending = useIsMutating({ mutationKey: ['fires'] }) > 0;
  const isFireStartPending = useIsMutating({ mutationKey: ['fires', 'start'] }) > 0;
  const [fireLayerError, setFireLayerError] = useState(false);
  const [outlineLayerError, setOutlineLayerError] = useState(false);
  const outline = useQuery({ ...api.fires.gridOutline(), enabled: loadedMap !== null });
  const hasOutlineError =
    outline.isError || outline.errorUpdatedAt > outline.dataUpdatedAt || outlineLayerError;

  const handleFireSelectionChange = useCallback((selecting: boolean) => {
    setIsSelectingFire(selecting);
    if (selecting) setOpenTooltipSensorId(null);
  }, []);

  const handleFireStarted = useCallback(
    (response: FireStartResponse) => {
      setLocallyStartedSimulationId(response.simulationId);
      onFireStarted?.(response);
    },
    [onFireStarted],
  );

  const { data: sensors, isLoading: isSensorsLoading } = useQuery(api.sensors.list());
  const {
    selectedSensorId,
    setSelectedSensorId,
    selectedAlertId,
    activeFireSimulationId,
    activeFireIgnitionCellId,
    showStartedFire,
    clearFire,
  } = useAppStore(
    useShallow((state) => ({
      selectedSensorId: state.selectedSensorId,
      setSelectedSensorId: state.setSelectedSensorId,
      selectedAlertId: state.selectedAlertId,
      activeFireSimulationId: state.activeFireSimulationId,
      activeFireIgnitionCellId: state.activeFireIgnitionCellId,
      showStartedFire: state.showStartedFire,
      clearFire: state.clearFire,
    })),
  );
  const queryClient = useQueryClient();
  const currentFire = useQuery(api.fires.current({ poll: true, startPending: isFireStartPending }));
  const fireGrid = useQuery({
    ...api.fires.grid(),
    enabled: activeFireSimulationId !== null,
  });
  const {
    data: fireState,
    isPending: isFireStateLoading,
    isError: isFireStateError,
    isFetching: isFireStateFetching,
    errorUpdatedAt: fireStateErrorUpdatedAt,
    dataUpdatedAt: fireStateDataUpdatedAt,
    refetch: refetchFireState,
  } = useQuery(
    api.fires.state(activeFireSimulationId, {
      running: currentFire.data?.status !== 'idle',
    }),
  );
  const hasFireStateError = isFireStateError || fireStateErrorUpdatedAt > fireStateDataUpdatedAt;
  const isFireIdle = !currentFire.isError && currentFire.data?.status === 'idle';

  useEffect(() => {
    if (!isFireIdle || !activeFireSimulationId) return;
    const queryKey = api.fires.state(activeFireSimulationId).queryKey;
    // Confirm the final snapshot even if the previous one contained no burning cells.
    // A completed retry series requires a user action before another consultation.
    if (queryClient.getQueryState(queryKey)?.status !== 'error') {
      void queryClient.invalidateQueries({ queryKey });
    }
  }, [isFireIdle, activeFireSimulationId, queryClient]);
  const ignitionCellId =
    fireState?.simulationId === activeFireSimulationId &&
    fireState?.cells.some((cell) => cell.cellId === activeFireIgnitionCellId)
      ? activeFireIgnitionCellId
      : null;
  const { data: alerts } = useQuery(api.alerts.list());
  // Per-sensor alert data, rebuilt only when the alerts change (not on every render).
  const alertSeverities = useMemo(() => highestSeverityBySensor(alerts ?? []), [alerts]);
  const alertsBySensor = useMemo(() => {
    const grouped = new globalThis.Map<string, Alert[]>();
    for (const alert of alerts ?? []) {
      grouped.set(alert.sensorId, [...(grouped.get(alert.sensorId) ?? []), alert]);
    }
    return grouped;
  }, [alerts]);
  const selectedAlert = alerts?.find((alert) => alert.id === selectedAlertId);
  const [alertLng, alertLat] =
    sensors?.find((sensor) => sensor.id === selectedAlert?.sensorId)?.location.coordinates ?? [];
  const layers = usePreferencesStore((state) => state.layers);
  // Hiding fire cells must not hide the fact that simulated results are displayed.
  const hasDisplayedSimulation = activeFireSimulationId !== null;
  const hasCurrentSimulation =
    currentFire.data?.status === 'active' || currentFire.data?.status === 'starting';
  const showSimulationBanner = hasCurrentSimulation || hasDisplayedSimulation;
  const fireCellCounts =
    fireState && fireState.simulationId === activeFireSimulationId
      ? {
          burning: isFireIdle
            ? 0
            : fireState.cells.filter((cell) => cell.state === 'burning').length,
          burned: fireState.cells.filter((cell) => cell.state === 'burned').length,
          total: fireState.cells.length,
          affectedPercentage:
            fireGrid.data && fireGrid.data.cells.length > 0
              ? (fireState.cells.length / fireGrid.data.cells.length) * 100
              : null,
        }
      : undefined;
  const simulationStatus: FireSimulationStatus =
    currentFire.isError || !currentFire.data
      ? 'unavailable'
      : currentFire.data.status === 'idle'
        ? 'ended'
        : currentFire.data.status;
  const currentSimulationId =
    currentFire.data?.status === 'active' ? currentFire.data.fire.simulationId : null;
  const completedSimulationId = simulationStatus === 'ended' ? activeFireSimulationId : null;

  useEffect(() => {
    if (currentFire.data?.status !== 'active') return;
    const fire = currentFire.data.fire;
    if (
      fire.simulationId !== activeFireSimulationId ||
      fire.ignitionCellId !== activeFireIgnitionCellId
    ) {
      showStartedFire(fire);
    }
  }, [currentFire.data, activeFireSimulationId, activeFireIgnitionCellId, showStartedFire]);

  // 1. Initialize Map
  useEffect(() => {
    if (!mapContainerRef.current) return;
    const markerInstances = markersRef.current;

    // Guard against jsdom / environments without WebGL
    const hasWebGL = (() => {
      try {
        const canvas = document.createElement('canvas');
        return Boolean(
          window.WebGLRenderingContext &&
          (canvas.getContext('webgl') || canvas.getContext('experimental-webgl')),
        );
      } catch {
        return false;
      }
    })();

    if (!hasWebGL) {
      return;
    }

    const initialBasemap = usePreferencesStore.getState().basemap;
    const map = new Map({
      container: mapContainerRef.current,
      style: basemapStyle(initialBasemap),
      // Compact "i" button; collapsed below once the map has loaded.
      attributionControl: { compact: true },
      center: [-74.5, 46.2],
      zoom: 12.5,
      maxZoom: 19,
      // Resizing is handled below with a synchronous redraw; MapLibre's own tracking
      // would resize a second time and leave a blank frame (flicker while dragging the panel).
      trackResize: false,
    });

    map.addControl(new NavigationControl({ showCompass: true }), 'top-right');
    map.addControl(
      new RecentreControl(() =>
        map.fitBounds(MONITORED_VIEW_BOUNDS, { padding: MAP_FRAME_PADDING }),
      ),
      'top-right',
    );

    map.on('error', () => {
      setBasemapError(true);
    });

    map.on('sourcedata', (e) => {
      if (e.tile && !e.sourceId.startsWith('monitored-area')) {
        setBasemapError(false);
      }
    });

    map.on('remove', () => setLoadedMap(null));

    map.on('load', () => {
      // Start with the attribution collapsed behind its "i" button.
      mapContainerRef.current
        ?.querySelector('.maplibregl-ctrl-attrib')
        ?.classList.remove('maplibregl-compact-show');
      mapContainerRef.current
        ?.querySelector('details.maplibregl-ctrl-attrib')
        ?.removeAttribute('open');

      if (!map.getSource(GRID_OUTLINE_SOURCE_ID)) {
        map.addSource(GRID_OUTLINE_SOURCE_ID, {
          type: 'geojson',
          data: EMPTY_FIRE_GEOJSON,
        });
      }

      if (!map.getLayer('monitored-area-line')) {
        map.addLayer({
          id: 'monitored-area-line',
          type: 'line',
          source: GRID_OUTLINE_SOURCE_ID,
          paint: {
            'line-color': ZONE_LINE_COLOR[initialBasemap],
            'line-width': 1.5,
            'line-dasharray': [4, 3],
          },
        });
      }
      if (!map.getSource(FIRE_STATE_SOURCE_ID)) {
        map.addSource(FIRE_STATE_SOURCE_ID, {
          type: 'geojson',
          data: EMPTY_FIRE_GEOJSON,
        });

        map.addLayer({
          id: FIRE_STATE_LAYER_ID,
          type: 'fill',
          source: FIRE_STATE_SOURCE_ID,
          layout: {
            visibility: usePreferencesStore.getState().layers.fire ? 'visible' : 'none',
          },
          paint: {
            'fill-color': [
              'match',
              ['get', 'state'],
              'burning',
              '#ef4444',
              'burned',
              '#57534e',
              '#57534e',
            ],
            'fill-opacity': 0.65,
            'fill-outline-color': [
              'match',
              ['get', 'state'],
              'burning',
              '#991b1b',
              'burned',
              '#292524',
              '#292524',
            ],
          },
        });

        map.addLayer({
          id: FIRE_IGNITION_LAYER_ID,
          type: 'line',
          source: FIRE_STATE_SOURCE_ID,
          filter: ['==', ['get', 'cellId'], ''],
          layout: {
            visibility: usePreferencesStore.getState().layers.fire ? 'visible' : 'none',
          },
          paint: { 'line-color': '#facc15', 'line-width': 3 },
        });
      }

      setLoadedMap(map);
    });

    mapInstanceRef.current = map;

    return () => {
      markerInstances.forEach((marker) => marker.remove());
      markerInstances.clear();
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  // The map runs under the floating panels. Overlays and controls follow the visible area
  // through CSS variables, the camera through its padding, so framing, Recentre and
  // Locate on map target what the operator actually sees.
  // Frame the monitored area once. Later size changes (window, side panel, simulation
  // menu) keep the operator's current view instead of resetting pan and zoom.
  useLayoutEffect(() => {
    const area = mapAreaRef.current;
    const container = mapContainerRef.current;
    if (!area || !container) return;
    const viewport = viewportRef?.current ?? null;

    const followLayout = () => {
      const bounds = container.getBoundingClientRect();
      const { width, height } = bounds;
      if (width === 0 || height === 0) return;
      const inset = viewport ? visibleInset(bounds, viewport.getBoundingClientRect()) : NO_INSET;
      publishInset(area, inset);

      if (!loadedMap?.getStyle()) return;
      const previous = mapLayoutRef.current?.map === loadedMap ? mapLayoutRef.current : null;
      const isNewSize = previous?.width !== width || previous.height !== height;
      const isNewInset = !previous || !sameInset(previous.inset, inset);
      if (!isNewSize && !isNewInset) return;

      if (isNewSize) {
        // Resizing clears the canvas: redraw in the same frame so it never shows blank.
        loadedMap.resize();
        loadedMap.redraw();
      }
      if (!previous) {
        loadedMap.setPadding(inset);
        loadedMap.fitBounds(MONITORED_VIEW_BOUNDS, { padding: MAP_FRAME_PADDING, duration: 0 });
      } else if (isNewInset) {
        // A panel sliding over the map leaves what is on screen where it is.
        const center = loadedMap.unproject([
          inset.left + (width - inset.left - inset.right) / 2,
          inset.top + (height - inset.top - inset.bottom) / 2,
        ]);
        loadedMap.jumpTo({ center, padding: inset });
      }
      mapLayoutRef.current = { map: loadedMap, width, height, inset };
    };

    followLayout();
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(followLayout);
    observer?.observe(container);
    if (viewport) observer?.observe(viewport);
    window.addEventListener('resize', followLayout);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', followLayout);
    };
  }, [loadedMap, viewportRef]);

  useEffect(() => {
    if (!loadedMap) return;
    const source = loadedMap.getSource(GRID_OUTLINE_SOURCE_ID);
    if (!(source instanceof GeoJSONSource)) return;

    let active = true;
    void source
      .setData(outline.data?.geometry ?? EMPTY_FIRE_GEOJSON)
      .then(() => {
        if (active) setOutlineLayerError(false);
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.error('Failed to update the monitored area outline.', error);
        setOutlineLayerError(true);
      });
    return () => {
      active = false;
    };
  }, [loadedMap, outline.data, outline.dataUpdatedAt]);

  useEffect(() => {
    if (!loadedMap) return;

    const source = loadedMap.getSource(FIRE_STATE_SOURCE_ID);
    if (!(source instanceof GeoJSONSource)) return;

    let effectActive = true;

    void source
      .setData(fireState ? toFireGeoJson(fireState) : EMPTY_FIRE_GEOJSON)
      .then(() => {
        if (effectActive) setFireLayerError(false);
      })
      .catch((error: unknown) => {
        if (!effectActive) return;
        console.error('Failed to update the fire map layer.', error);
        setFireLayerError(true);
      });

    return () => {
      effectActive = false;
    };
  }, [fireState, loadedMap]);

  useEffect(() => {
    if (!loadedMap) return;

    const visibility = layers.fire ? 'visible' : 'none';
    loadedMap.setLayoutProperty(FIRE_STATE_LAYER_ID, 'visibility', visibility);
    loadedMap.setLayoutProperty(FIRE_IGNITION_LAYER_ID, 'visibility', visibility);
  }, [layers.fire, loadedMap]);

  // Map style chosen in the Layers panel. Overlays (zone, fire, ignition grid) are carried over
  // with their data so a switch never drops them.
  const basemap = usePreferencesStore((state) => state.basemap);
  const appliedBasemapRef = useRef(usePreferencesStore.getState().basemap);
  useEffect(() => {
    if (!loadedMap || appliedBasemapRef.current === basemap) return;
    appliedBasemapRef.current = basemap;
    loadedMap.setStyle(basemapStyle(basemap), {
      transformStyle: (previous, next) => keepOverlays(previous, next, basemap),
    });
  }, [basemap, loadedMap]);

  // Keep the grid outline visible while choosing an ignition point.
  const isZoneVisible = layers.zone || isSelectingFire;
  useEffect(() => {
    if (!loadedMap) return;

    for (const id of MONITORED_AREA_LAYER_IDS) {
      if (loadedMap.getLayer(id)) {
        loadedMap.setLayoutProperty(id, 'visibility', isZoneVisible ? 'visible' : 'none');
      }
    }
  }, [isZoneVisible, loadedMap]);

  useEffect(() => {
    if (!loadedMap) return;

    loadedMap.setFilter(FIRE_IGNITION_LAYER_ID, ['==', ['get', 'cellId'], ignitionCellId ?? '']);
  }, [ignitionCellId, loadedMap]);

  // 2. Keep marker elements stable while refreshing their sensor data.
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    let effectActive = true;
    const updateMarkerElements = (elements: SensorMapMarker[]) => {
      queueMicrotask(() => {
        if (effectActive) setMarkerElements(elements);
      });
    };

    const showSensors = layers.sensors;
    if (!showSensors || !sensors || sensors.length === 0) {
      markersRef.current.forEach((marker) => marker.remove());
      markersRef.current.clear();
      updateMarkerElements([]);
      return () => {
        effectActive = false;
      };
    }

    const sensorIds = new Set(sensors.map((sensor) => sensor.id));
    markersRef.current.forEach((marker, sensorId) => {
      if (!sensorIds.has(sensorId)) {
        marker.remove();
        markersRef.current.delete(sensorId);
      }
    });

    const nextMarkerElements: SensorMapMarker[] = [];

    sensors.forEach((sensor) => {
      const [lng, lat] = sensor.location.coordinates;
      if (typeof lng !== 'number' || typeof lat !== 'number') return;
      const coords: [number, number] = [lng, lat];

      const isSelected = sensor.id === selectedSensorId;
      let marker = markersRef.current.get(sensor.id);
      if (!marker) {
        const element = document.createElement('div');
        marker = new Marker({ element }).setLngLat(coords).addTo(map);
        markersRef.current.set(sensor.id, marker);
      } else {
        marker.setLngLat(coords);
      }

      const element = marker.getElement();
      element.style.pointerEvents = isSelectingFire ? 'none' : '';
      element.style.width = isSelected ? '26px' : '18px';
      element.style.height = isSelected ? '26px' : '18px';

      nextMarkerElements.push({ sensor, element });
    });

    updateMarkerElements(nextMarkerElements);

    return () => {
      effectActive = false;
    };
  }, [sensors, selectedSensorId, layers.sensors, isSelectingFire]);

  // "Locate on map": centre and zoom on the sensor (each request, even for the same
  // sensor), then pulse its marker so the eye finds it. Selection alone never moves the map.
  const sensorFocusRequest = useAppStore((state) => state.sensorFocusRequest);
  const hoveredSensorId = useAppStore((state) => state.hoveredSensorId);
  // The pulse lasts while its request is the latest one and has not expired.
  const [expiredFocusNonce, setExpiredFocusNonce] = useState<number | null>(null);
  const pulsingSensorId =
    sensorFocusRequest && sensorFocusRequest.nonce !== expiredFocusNonce
      ? sensorFocusRequest.sensorId
      : null;
  useEffect(() => {
    if (!sensorFocusRequest) return;
    // Read from the cache so a sensors refresh alone never moves the map.
    const sensor = queryClient
      .getQueryData(api.sensors.list().queryKey)
      ?.find((candidate) => candidate.id === sensorFocusRequest.sensorId);
    const map = mapInstanceRef.current;
    if (!sensor || !map) return;
    const [longitude, latitude] = sensor.location.coordinates;
    if (typeof longitude !== 'number' || typeof latitude !== 'number') return;

    map.easeTo({
      center: [longitude, latitude],
      zoom: Math.max(map.getZoom(), LOCATE_ZOOM),
    });
    const { nonce } = sensorFocusRequest;
    const timeout = setTimeout(() => setExpiredFocusNonce(nonce), LOCATE_PULSE_MS);
    return () => clearTimeout(timeout);
  }, [sensorFocusRequest, queryClient]);

  // Center the map on the sensor of the alert opened in the details.
  useEffect(() => {
    if (alertLng === undefined || alertLat === undefined) return;
    mapInstanceRef.current?.easeTo({ center: [alertLng, alertLat] });
  }, [alertLng, alertLat]);

  const handleTooltipOpenChange = useCallback((sensorId: string, open: boolean) => {
    setOpenTooltipSensorId((current) => (open ? sensorId : current === sensorId ? null : current));
  }, []);

  const activeSensorsCount = sensors?.filter((sensor) => sensor.disabledAt === null).length ?? 0;
  const totalCount = sensors?.length ?? 0;
  // One count per marker colour.
  const sensorStateCounts: SensorStateCounts = {
    normal: 0,
    inactive: 0,
    info: 0,
    warning: 0,
    critical: 0,
  };
  for (const sensor of sensors ?? []) {
    sensorStateCounts[sensorState(sensor, alertSeverities.get(sensor.id))] += 1;
  }

  return (
    <>
      <Card className="h-full gap-0 rounded-none py-0 ring-0">
        <CardContent className="flex min-h-0 flex-1 flex-col p-0">
          <div ref={mapAreaRef} className="relative min-h-0 flex-1">
            {/* maplibre-gl.css forces position: relative on the map container,
                so the absolute fill lives on a wrapper. */}
            <div className="absolute inset-0">
              <div
                ref={mapContainerRef}
                data-testid="sensor-map-canvas"
                className="h-full w-full bg-muted/30"
              />
            </div>
            {/* Overlays stay in the visible area. No z-index here, so their own
                z-indexes keep stacking with the fire controls as before. */}
            <div className={`pointer-events-none absolute ${MAP_VISIBLE_AREA}`}>
              {/* Simulated content on screen: a violet frame drawn over the visible map,
                  without changing its size. */}
              {showSimulationBanner && (
                <div
                  aria-hidden="true"
                  data-testid="simulation-frame"
                  className="pointer-events-none absolute inset-0 z-10 ring-2 ring-violet-500/70 ring-inset"
                />
              )}
              {isSensorsLoading && (
                <div className="pointer-events-auto absolute inset-0 z-10 flex items-center justify-center bg-background/50 backdrop-blur-xs">
                  <span className="text-sm font-medium text-muted-foreground">
                    Loading monitored sensor fleet onto map...
                  </span>
                </div>
              )}
            </div>
            <FireSimulationControls
              map={loadedMap}
              isSelecting={isSelectingFire}
              onSelectingChange={handleFireSelectionChange}
              onFireStarted={handleFireStarted}
              endTargetId={endTargetId}
              onEndTargetChange={setEndTargetId}
              status={
                showSimulationBanner && (
                  <FireSimulationBanner
                    status={simulationStatus}
                    onClear={
                      completedSimulationId ? () => clearFire(completedSimulationId) : undefined
                    }
                    actionsDisabled={isFireCommandPending}
                    animateEntry={
                      locallyStartedSimulationId !== null &&
                      locallyStartedSimulationId === currentSimulationId
                    }
                    ignitedAt={
                      currentFire.data?.status === 'active'
                        ? currentFire.data.fire.ignitedAt
                        : undefined
                    }
                    weather={
                      currentFire.data?.status === 'active'
                        ? currentFire.data.fire.weather
                        : undefined
                    }
                    counts={fireCellCounts}
                  />
                )
              }
              mapLayers={
                <div className="pointer-events-auto max-h-full max-w-full overflow-y-auto">
                  <MapLegend
                    activeSensorCount={activeSensorsCount}
                    sensorCount={totalCount}
                    stateCounts={sensorStateCounts}
                    isSensorsLoading={isSensorsLoading}
                    hasFire={activeFireSimulationId !== null}
                    hasIgnitionCell={ignitionCellId !== null}
                  />
                </div>
              }
              mapMessages={
                <>
                  {loadedMap && isZoneVisible && (
                    <>
                      {hasOutlineError ? (
                        <div className="pointer-events-auto space-y-2 rounded-md border bg-card px-3 py-2 shadow-sm">
                          <p role="alert">Monitored area outline could not be loaded.</p>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={outline.isFetching}
                            aria-busy={outline.isFetching}
                            onClick={() => void outline.refetch()}
                          >
                            Retry outline loading
                          </Button>
                        </div>
                      ) : outline.isPending ? (
                        <p role="status" className="rounded-md border bg-card px-3 py-2 shadow-sm">
                          Loading monitored area outline...
                        </p>
                      ) : outline.data?.geometry === null ? (
                        <p role="status" className="rounded-md border bg-card px-3 py-2 shadow-sm">
                          No monitored area outline is available.
                        </p>
                      ) : null}
                    </>
                  )}

                  {activeFireSimulationId &&
                    layers.fire &&
                    ((!fireState && isFireStateLoading) ||
                      hasFireStateError ||
                      fireState?.cells.length === 0) && (
                      <div className="pointer-events-auto space-y-2 rounded-md border bg-card p-2 text-xs shadow-sm">
                        {!fireState && isFireStateLoading && !hasFireStateError && (
                          <p role="status">Loading fire state...</p>
                        )}
                        {hasFireStateError && (
                          <div className="space-y-2">
                            <p role="alert" className="text-destructive">
                              {fireState
                                ? 'Fire updates are paused. The last received state is still displayed.'
                                : 'Fire state could not be loaded.'}
                            </p>
                            <Button
                              variant="outline"
                              size="xs"
                              disabled={isFireStateFetching}
                              aria-busy={isFireStateFetching}
                              onClick={() => void refetchFireState()}
                            >
                              Retry fire updates
                            </Button>
                          </div>
                        )}
                        {!hasFireStateError && fireState?.cells.length === 0 && (
                          <p role="status">No fire cells are available.</p>
                        )}
                      </div>
                    )}
                  {(basemapError || fireLayerError) && (
                    <div className="flex max-w-[32rem] flex-col gap-2 text-xs">
                      {basemapError && (
                        <div
                          role="alert"
                          className="rounded-md border border-amber-500/50 bg-card px-3 py-2 text-amber-700 shadow-sm dark:text-amber-300"
                        >
                          Base map temporarily unavailable. The monitored area is still shown.
                        </div>
                      )}
                      {fireLayerError && (
                        <div
                          role="alert"
                          className="rounded-md border border-red-500/50 bg-card px-3 py-2 text-red-700 shadow-sm dark:text-red-300"
                        >
                          Fire map temporarily unavailable. The last displayed state is retained.
                        </div>
                      )}
                    </div>
                  )}
                </>
              }
            />
          </div>
        </CardContent>
      </Card>
      {markerElements.map(({ sensor, element }) =>
        createPortal(
          <SensorMarker
            sensor={sensor}
            state={sensorState(sensor, alertSeverities.get(sensor.id))}
            alerts={alertsBySensor.get(sensor.id) ?? NO_ALERTS}
            isSelected={sensor.id === selectedSensorId}
            isHovered={sensor.id === hoveredSensorId}
            isPulsing={sensor.id === pulsingSensorId}
            highlightSeverity={
              selectedAlert?.sensorId === sensor.id ? selectedAlert.severity : undefined
            }
            isTooltipOpen={openTooltipSensorId === sensor.id}
            isSelectingFire={isSelectingFire}
            onTooltipOpenChange={handleTooltipOpenChange}
            onSelect={setSelectedSensorId}
          />,
          element,
          sensor.id,
        ),
      )}
    </>
  );
}
