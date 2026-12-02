import { describe, expect, it } from 'vitest';
import type { StyleSpecification } from 'maplibre-gl';
import { basemapStyle, isOverlaySource, keepOverlays } from '../basemap';

describe('basemap', () => {
  it('offers streets, topographic and satellite styles with their attribution', () => {
    expect(basemapStyle('streets')).toBe('https://tiles.openfreemap.org/styles/liberty');

    const topo = basemapStyle('topographic') as StyleSpecification;
    expect(topo.sources.opentopomap).toMatchObject({
      type: 'raster',
      tiles: expect.arrayContaining(['https://a.tile.opentopomap.org/{z}/{x}/{y}.png']),
      attribution: expect.stringContaining('OpenTopoMap'),
    });

    const satellite = basemapStyle('satellite') as StyleSpecification;
    expect(satellite.sources['esri-world-imagery']).toMatchObject({
      type: 'raster',
      attribution: expect.stringContaining('Esri'),
    });
  });

  it('recognises the overlays added by the app', () => {
    expect(isOverlaySource('monitored-area')).toBe(true);
    expect(isOverlaySource('monitored-area-outline')).toBe(true);
    expect(isOverlaySource('fire-state')).toBe(true);
    expect(isOverlaySource('fire-ignition-grid')).toBe(true);
    expect(isOverlaySource('openmaptiles')).toBe(false);
  });

  it('keeps overlays on top of a new basemap and recolours the zone for it', () => {
    const previous = {
      version: 8,
      sources: {
        openmaptiles: { type: 'vector', url: 'old' },
        'monitored-area': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
        'monitored-area-outline': {
          type: 'geojson',
          data: {
            type: 'MultiLineString',
            coordinates: [
              [
                [-74.5, 46.2],
                [-74.49, 46.2],
                [-74.49, 46.21],
                [-74.5, 46.2],
              ],
            ],
          },
        },
        'fire-state': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      },
      layers: [
        { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water' },
        {
          id: 'monitored-area-line',
          type: 'line',
          source: 'monitored-area-outline',
          paint: { 'line-color': '#334155', 'line-width': 1.5 },
        },
        { id: 'fire-state-cells', type: 'fill', source: 'fire-state' },
      ],
    } as StyleSpecification;
    const next = basemapStyle('satellite') as StyleSpecification;

    const result = keepOverlays(previous, next, 'satellite');

    expect(Object.keys(result.sources)).toEqual([
      'esri-world-imagery',
      'monitored-area',
      'monitored-area-outline',
      'fire-state',
    ]);
    expect(result.layers.map((layer) => layer.id)).toEqual([
      'esri-world-imagery',
      'monitored-area-line',
      'fire-state-cells',
    ]);
    expect(result.layers[1]).toMatchObject({
      source: 'monitored-area-outline',
      paint: { 'line-color': '#f8fafc', 'line-width': 1.5 },
    });
    expect(result.sources['monitored-area-outline']).toEqual(
      previous.sources['monitored-area-outline'],
    );
    expect(keepOverlays(undefined, next, 'satellite')).toBe(next);
  });
});
