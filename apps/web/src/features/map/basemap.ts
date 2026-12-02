import type { StyleSpecification } from 'maplibre-gl';

export type Basemap = 'streets' | 'topographic' | 'satellite';

// Basemaps are data the operator reads, so they stay the same in both UI themes.
// Topographic first and by default: terrain (slope, relief) matters most for fire spread.
export const BASEMAPS: { value: Basemap; label: string }[] = [
  { value: 'topographic', label: 'Topo' },
  { value: 'streets', label: 'Streets' },
  { value: 'satellite', label: 'Satellite' },
];

function rasterStyle(id: string, tiles: string[], maxzoom: number, attribution: string) {
  return {
    version: 8,
    sources: { [id]: { type: 'raster', tiles, tileSize: 256, maxzoom, attribution } },
    layers: [{ id, type: 'raster', source: id }],
  } satisfies StyleSpecification;
}

/**
 * - Streets: OpenFreeMap "Liberty", a vector style from OpenStreetMap data (no API key);
 *   vegetation, water and roads stay clearly readable. VITE_MAP_STYLE_URL overrides it.
 * - Topographic: OpenTopoMap, contour lines and relief (slope drives fire spread).
 * - Satellite: Esri World Imagery, real forest cover, clearings and buildings.
 * Each style carries its own attribution, shown by MapLibre's attribution control.
 */
export function basemapStyle(basemap: Basemap): string | StyleSpecification {
  switch (basemap) {
    case 'topographic':
      return rasterStyle(
        'opentopomap',
        ['a', 'b', 'c'].map((server) => `https://${server}.tile.opentopomap.org/{z}/{x}/{y}.png`),
        17,
        'Map data © OpenStreetMap contributors, SRTM · Map style © OpenTopoMap (CC-BY-SA)',
      );
    case 'satellite':
      return rasterStyle(
        'esri-world-imagery',
        [
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        ],
        19,
        'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
      );
    case 'streets':
      return import.meta.env.VITE_MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/liberty';
  }
}

// Neutral zone outline that reads on each basemap; never a severity colour.
export const ZONE_LINE_COLOR: Record<Basemap, string> = {
  streets: '#334155',
  topographic: '#334155',
  satellite: '#f8fafc',
};

// Sources added by the app on top of the basemap (zone, fire, ignition picking).
export function isOverlaySource(id: string): boolean {
  return id.startsWith('monitored-area') || id.startsWith('fire-');
}

/**
 * `setStyle` replaces every source and layer. This keeps the app's overlays (with their
 * current GeoJSON data and visibility) on top of the new basemap, recoloured for it.
 */
export function keepOverlays(
  previous: StyleSpecification | undefined,
  next: StyleSpecification,
  basemap: Basemap,
): StyleSpecification {
  if (!previous) return next;

  const overlaySources = Object.fromEntries(
    Object.entries(previous.sources).filter(([id]) => isOverlaySource(id)),
  );
  const overlayLayers = previous.layers
    .filter(
      (layer) =>
        'source' in layer && typeof layer.source === 'string' && isOverlaySource(layer.source),
    )
    .map((layer) => {
      if (layer.id === 'monitored-area-line' && layer.type === 'line') {
        return { ...layer, paint: { ...layer.paint, 'line-color': ZONE_LINE_COLOR[basemap] } };
      }
      if (layer.id === 'monitored-area-fill' && layer.type === 'fill') {
        return { ...layer, paint: { ...layer.paint, 'fill-color': ZONE_LINE_COLOR[basemap] } };
      }
      return layer;
    });

  return {
    ...next,
    sources: { ...next.sources, ...overlaySources },
    layers: [...next.layers, ...overlayLayers],
  };
}
