import { useEffect } from 'react';
import type { FireCell, GeoPoint } from '@spyro/contracts';
import type { GeoJSONSource, Map, MapMouseEvent } from 'maplibre-gl';

export type FireIgnitionSelection = {
  point: GeoPoint;
  cell: FireCell;
};

type FireIgnitionLayerProps = {
  map: Map | null;
  cells: FireCell[];
  isSelecting: boolean;
  selection: FireIgnitionSelection | null;
  onSelect: (selection: FireIgnitionSelection) => void;
  onLocationError: (message: string) => void;
  onLayerError: (message: string | null) => void;
};

type IgnitionGeoJson = {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    properties: { cellId: string };
    geometry: FireCell['geometry'] | GeoPoint;
  }[];
};

// Centre of a grid cell (mean of its corners). The ignition marker sits there rather than
// at the clicked point, which may be on the cell edge.
export function cellCenter(cell: FireCell): [number, number] {
  const ring = cell.geometry.coordinates[0] ?? [];
  const corners = ring.slice(0, -1);
  const sum = corners.reduce(([x, y], [lng, lat]) => [x + lng, y + lat], [0, 0]);
  return [sum[0] / corners.length, sum[1] / corners.length];
}

const GRID_SOURCE_ID = 'fire-ignition-grid';
export const FIRE_IGNITION_GRID_FILL_ID = 'fire-ignition-grid-fill';
const GRID_LINE_ID = 'fire-ignition-grid-line';
const PREVIEW_SOURCE_ID = 'fire-ignition-preview';
const PREVIEW_FILL_ID = 'fire-ignition-preview-fill';
const PREVIEW_LINE_ID = 'fire-ignition-preview-line';
const PREVIEW_POINT_ID = 'fire-ignition-preview-point';
const LAYER_ERROR = 'Simulation grid could not be displayed.';
const EMPTY_GEOJSON: IgnitionGeoJson = { type: 'FeatureCollection', features: [] };

export function FireIgnitionLayer({
  map,
  cells,
  isSelecting,
  selection,
  onSelect,
  onLocationError,
  onLayerError,
}: FireIgnitionLayerProps) {
  useEffect(() => {
    if (!map) return;

    try {
      map.addSource(GRID_SOURCE_ID, { type: 'geojson', data: EMPTY_GEOJSON });
      map.addSource(PREVIEW_SOURCE_ID, { type: 'geojson', data: EMPTY_GEOJSON });
      map.addLayer({
        id: FIRE_IGNITION_GRID_FILL_ID,
        type: 'fill',
        source: GRID_SOURCE_ID,
        layout: { visibility: 'none' },
        paint: { 'fill-color': '#64748b', 'fill-opacity': 0.12 },
      });
      map.addLayer({
        id: GRID_LINE_ID,
        type: 'line',
        source: GRID_SOURCE_ID,
        layout: { visibility: 'none' },
        paint: { 'line-color': '#94a3b8', 'line-width': 0.75, 'line-opacity': 0.65 },
      });
      map.addLayer({
        id: PREVIEW_FILL_ID,
        type: 'fill',
        source: PREVIEW_SOURCE_ID,
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'fill-color': '#8b5cf6', 'fill-opacity': 0.3 },
      });
      map.addLayer({
        id: PREVIEW_LINE_ID,
        type: 'line',
        source: PREVIEW_SOURCE_ID,
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'line-color': '#7c3aed', 'line-width': 2.5 },
      });
      map.addLayer({
        id: PREVIEW_POINT_ID,
        type: 'circle',
        source: PREVIEW_SOURCE_ID,
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          'circle-color': '#7c3aed',
          'circle-radius': 6,
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2,
        },
      });
    } catch {
      onLayerError(LAYER_ERROR);
    }

    return () => {
      // The parent may already have removed the map during unmount.
      if (!map.getStyle()) return;

      for (const id of [
        PREVIEW_POINT_ID,
        PREVIEW_LINE_ID,
        PREVIEW_FILL_ID,
        GRID_LINE_ID,
        FIRE_IGNITION_GRID_FILL_ID,
      ]) {
        if (map.getLayer(id)) map.removeLayer(id);
      }
      for (const id of [PREVIEW_SOURCE_ID, GRID_SOURCE_ID]) {
        if (map.getSource(id)) map.removeSource(id);
      }
    };
  }, [map, onLayerError]);

  useEffect(() => {
    if (!map) return;
    let active = true;

    const grid: IgnitionGeoJson = {
      type: 'FeatureCollection',
      features: cells.map((cell) => ({
        type: 'Feature',
        properties: { cellId: cell.cellId },
        geometry: cell.geometry,
      })),
    };
    const preview: IgnitionGeoJson = selection
      ? {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: { cellId: selection.cell.cellId },
              geometry: selection.cell.geometry,
            },
            {
              type: 'Feature',
              properties: { cellId: selection.cell.cellId },
              geometry: { type: 'Point', coordinates: cellCenter(selection.cell) },
            },
          ],
        }
      : EMPTY_GEOJSON;

    try {
      const gridSource = map.getSource<GeoJSONSource>(GRID_SOURCE_ID);
      const previewSource = map.getSource<GeoJSONSource>(PREVIEW_SOURCE_ID);
      if (!gridSource || !previewSource) throw new Error('Ignition sources are unavailable.');

      for (const id of [FIRE_IGNITION_GRID_FILL_ID, GRID_LINE_ID]) {
        map.setLayoutProperty(id, 'visibility', isSelecting ? 'visible' : 'none');
      }
      for (const id of [PREVIEW_FILL_ID, PREVIEW_LINE_ID, PREVIEW_POINT_ID]) {
        map.setLayoutProperty(id, 'visibility', selection ? 'visible' : 'none');
      }

      void Promise.all([gridSource.setData(grid), previewSource.setData(preview)])
        .then(() => {
          if (active) onLayerError(null);
        })
        .catch(() => {
          if (active) onLayerError(LAYER_ERROR);
        });
    } catch {
      onLayerError(LAYER_ERROR);
    }

    return () => {
      active = false;
    };
  }, [map, cells, isSelecting, selection, onLayerError]);

  useEffect(() => {
    if (!map || !isSelecting) return;

    const canvas = map.getCanvas();
    const previousCursor = canvas.style.cursor;
    canvas.style.cursor = 'crosshair';

    const handleClick = (event: MapMouseEvent) => {
      try {
        const features = map.queryRenderedFeatures(event.point, {
          layers: [FIRE_IGNITION_GRID_FILL_ID],
        });

        const cellIds = new Set(
          features
            .filter((feature) => feature.layer.id === FIRE_IGNITION_GRID_FILL_ID)
            .map((feature) => feature.properties.cellId)
            .filter((cellId): cellId is string => typeof cellId === 'string'),
        );
        if (cellIds.size > 1) {
          onLocationError('Choose a point inside a single cell.');
          return;
        }
        const cell = cells.find((candidate) => cellIds.has(candidate.cellId));
        if (!cell) {
          onLocationError('No simulation cell is available at this location.');
          return;
        }
        if (cell.isWater) {
          onLocationError('Choose a land cell. Ignition on water is not allowed.');
          return;
        }

        onSelect({
          point: { type: 'Point', coordinates: [event.lngLat.lng, event.lngLat.lat] },
          cell,
        });
      } catch {
        onLayerError(LAYER_ERROR);
      }
    };

    map.on('click', handleClick);
    return () => {
      map.off('click', handleClick);
      canvas.style.cursor = previousCursor;
    };
  }, [map, cells, isSelecting, onSelect, onLocationError, onLayerError]);

  return null;
}
