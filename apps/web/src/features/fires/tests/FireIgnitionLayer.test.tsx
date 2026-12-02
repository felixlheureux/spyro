import { act, render, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FireGridResponseSchema } from '@spyro/contracts';
import type { Map, MapMouseEvent } from 'maplibre-gl';
import scenario from '../../../../../../data/fixtures/fire-simulation/scenario.json' with { type: 'json' };
import { cellCenter, FireIgnitionLayer, FIRE_IGNITION_GRID_FILL_ID } from '../FireIgnitionLayer';

const cells = FireGridResponseSchema.parse({ cells: scenario.cells }).cells;
const point = { type: 'Point' as const, coordinates: [-74.4998, 46.2001] as [number, number] };
const selection = { point, cell: cells[0] };
const clickEvent = {
  point: { x: 25, y: 40 },
  lngLat: { lng: point.coordinates[0], lat: point.coordinates[1] },
} as MapMouseEvent;

function feature(layerId: string, cellId?: string) {
  return { layer: { id: layerId }, properties: cellId ? { cellId } : {} };
}

function createMapMock() {
  const sources = new globalThis.Map<string, { setData: ReturnType<typeof vi.fn> }>();
  const layers = new globalThis.Map<string, unknown>();
  const listeners = new Set<(event: MapMouseEvent) => void>();
  const canvas = document.createElement('canvas');
  canvas.style.cursor = 'grab';
  const mock = {
    getStyle: vi.fn(() => ({ version: 8, sources: {}, layers: [] })),
    addSource: vi.fn((id: string) => {
      sources.set(id, { setData: vi.fn().mockResolvedValue(undefined) });
    }),
    getSource: vi.fn((id: string) => sources.get(id)),
    removeSource: vi.fn((id: string) => sources.delete(id)),
    addLayer: vi.fn((layer: { id: string }) => layers.set(layer.id, layer)),
    getLayer: vi.fn((id: string) => layers.get(id)),
    removeLayer: vi.fn((id: string) => layers.delete(id)),
    setLayoutProperty: vi.fn(),
    getCanvas: vi.fn(() => canvas),
    queryRenderedFeatures: vi.fn(() => [
      feature('monitored-area-fill'),
      feature(FIRE_IGNITION_GRID_FILL_ID, cells[0].cellId),
    ]),
    on: vi.fn((_type: string, listener: (event: MapMouseEvent) => void) => {
      listeners.add(listener);
    }),
    off: vi.fn((_type: string, listener: (event: MapMouseEvent) => void) => {
      listeners.delete(listener);
    }),
  };

  return {
    map: mock as unknown as Map,
    mock,
    sources,
    layers,
    canvas,
    click: () => act(() => listeners.forEach((listener) => listener(clickEvent))),
  };
}

function createProps(map: Map) {
  return {
    map,
    cells,
    isSelecting: true,
    selection: null,
    onSelect: vi.fn(),
    onLocationError: vi.fn(),
    onLayerError: vi.fn(),
  };
}

describe('FireIgnitionLayer', () => {
  it('displays API cell geometry while selecting and marks the chosen cell at its centre', async () => {
    const { map, mock, sources } = createMapMock();
    const props = createProps(map);
    const { rerender } = render(<FireIgnitionLayer {...props} />);

    expect(sources.get('fire-ignition-grid')?.setData).toHaveBeenCalledWith({
      type: 'FeatureCollection',
      features: cells.map((cell) => ({
        type: 'Feature',
        properties: { cellId: cell.cellId },
        geometry: cell.geometry,
      })),
    });
    expect(mock.setLayoutProperty).toHaveBeenCalledWith(
      FIRE_IGNITION_GRID_FILL_ID,
      'visibility',
      'visible',
    );

    rerender(<FireIgnitionLayer {...props} isSelecting={false} selection={selection} />);

    expect(mock.setLayoutProperty).toHaveBeenCalledWith(
      FIRE_IGNITION_GRID_FILL_ID,
      'visibility',
      'none',
    );
    expect(sources.get('fire-ignition-preview')?.setData).toHaveBeenLastCalledWith({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { cellId: cells[0].cellId },
          geometry: cells[0].geometry,
        },
        // The marker sits at the cell centre, not at the clicked point (which may be on an edge).
        {
          type: 'Feature',
          properties: { cellId: cells[0].cellId },
          geometry: { type: 'Point', coordinates: cellCenter(cells[0]) },
        },
      ],
    });
    expect(mock.setLayoutProperty).toHaveBeenCalledWith(
      'fire-ignition-preview-point',
      'visibility',
      'visible',
    );
    await waitFor(() => expect(props.onLayerError).toHaveBeenLastCalledWith(null));
  });

  it('selects the clicked GPS point and canonical API cell, deduplicating rendered features', () => {
    const { map, mock, click } = createMapMock();
    const props = createProps(map);
    mock.queryRenderedFeatures.mockReturnValue([
      feature('monitored-area-fill'),
      feature(FIRE_IGNITION_GRID_FILL_ID, cells[0].cellId),
      feature(FIRE_IGNITION_GRID_FILL_ID, cells[0].cellId),
    ]);
    render(<FireIgnitionLayer {...props} />);

    click();

    expect(mock.queryRenderedFeatures).toHaveBeenCalledWith(clickEvent.point, {
      layers: [FIRE_IGNITION_GRID_FILL_ID],
    });
    expect(props.onSelect).toHaveBeenCalledExactlyOnceWith(selection);
    expect(props.onSelect.mock.calls[0][0].cell).toBe(cells[0]);
    expect(props.onLocationError).not.toHaveBeenCalled();
  });

  it('allows a rendered land cell without requiring the old GPS rectangle', () => {
    const { map, mock, click } = createMapMock();
    const props = createProps(map);
    mock.queryRenderedFeatures.mockReturnValue([
      feature(FIRE_IGNITION_GRID_FILL_ID, cells[0].cellId),
    ]);
    render(<FireIgnitionLayer {...props} />);

    click();

    expect(props.onSelect).toHaveBeenCalledExactlyOnceWith(selection);
    expect(props.onLocationError).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: 'outside the grid',
      features: [],
      cells,
      message: 'No simulation cell is available at this location.',
    },
    {
      name: 'on water',
      features: [
        feature('monitored-area-fill'),
        feature(FIRE_IGNITION_GRID_FILL_ID, cells[0].cellId),
      ],
      cells: cells.map((cell, index) => (index === 0 ? { ...cell, isWater: true } : cell)),
      message: 'Choose a land cell. Ignition on water is not allowed.',
    },
    {
      name: 'without a rendered grid cell',
      features: [feature('monitored-area-fill')],
      cells,
      message: 'No simulation cell is available at this location.',
    },
    {
      name: 'with a cell missing from the API grid',
      features: [feature('monitored-area-fill'), feature(FIRE_IGNITION_GRID_FILL_ID, 'unknown')],
      cells,
      message: 'No simulation cell is available at this location.',
    },
    {
      name: 'between two distinct cells',
      features: [
        feature('monitored-area-fill'),
        feature(FIRE_IGNITION_GRID_FILL_ID, cells[0].cellId),
        feature(FIRE_IGNITION_GRID_FILL_ID, cells[1].cellId),
      ],
      cells,
      message: 'Choose a point inside a single cell.',
    },
  ])('rejects a location $name', ({ features, cells: grid, message }) => {
    const { map, mock, click } = createMapMock();
    const props = createProps(map);
    mock.queryRenderedFeatures.mockReturnValue(features);
    render(<FireIgnitionLayer {...props} cells={grid} />);

    click();

    expect(props.onSelect).not.toHaveBeenCalled();
    expect(props.onLocationError).toHaveBeenCalledExactlyOnceWith(message);
  });

  it('only listens during selection and restores the cursor and its own map resources', () => {
    const { map, mock, click, canvas, sources, layers } = createMapMock();
    const props = createProps(map);
    const { rerender, unmount } = render(<FireIgnitionLayer {...props} isSelecting={false} />);
    expect(mock.on).not.toHaveBeenCalled();
    expect(canvas.style.cursor).toBe('grab');

    rerender(<FireIgnitionLayer {...props} />);
    expect(canvas.style.cursor).toBe('crosshair');
    expect(mock.on).toHaveBeenCalledWith('click', expect.any(Function));

    rerender(<FireIgnitionLayer {...props} isSelecting={false} />);
    click();
    expect(props.onSelect).not.toHaveBeenCalled();
    expect(mock.off).toHaveBeenCalledWith('click', expect.any(Function));
    expect(canvas.style.cursor).toBe('grab');

    unmount();
    expect(sources.size).toBe(0);
    expect(layers.size).toBe(0);
    expect(mock.removeSource).toHaveBeenCalledWith('fire-ignition-preview');
    expect(mock.removeSource).toHaveBeenCalledWith('fire-ignition-grid');
  });

  it('reports failed data updates and ignores a pending rejection after unmount', async () => {
    const { map, sources } = createMapMock();
    const props = createProps(map);
    const { rerender, unmount } = render(<FireIgnitionLayer {...props} />);
    await waitFor(() => expect(props.onLayerError).toHaveBeenLastCalledWith(null));

    const gridSource = sources.get('fire-ignition-grid')!;
    gridSource.setData.mockRejectedValueOnce(new Error('Worker unavailable'));
    rerender(<FireIgnitionLayer {...props} cells={[...cells]} />);
    await waitFor(() =>
      expect(props.onLayerError).toHaveBeenLastCalledWith(
        'Simulation grid could not be displayed.',
      ),
    );

    let rejectUpdate: (error: Error) => void;
    const pendingUpdate = new Promise<void>((_resolve, reject) => {
      rejectUpdate = reject;
    });
    gridSource.setData.mockReturnValueOnce(pendingUpdate);
    rerender(<FireIgnitionLayer {...props} cells={[...cells]} />);
    props.onLayerError.mockClear();
    unmount();
    await act(async () => {
      rejectUpdate(new Error('Map already removed'));
    });
    expect(props.onLayerError).not.toHaveBeenCalled();
  });

  it('computes the centre of a cell from its corners', () => {
    const square = {
      ...cells[0],
      geometry: {
        type: 'Polygon' as const,
        coordinates: [
          [
            [-74.5, 46.2],
            [-74.4, 46.2],
            [-74.4, 46.3],
            [-74.5, 46.3],
            [-74.5, 46.2],
          ],
        ],
      },
    };

    const [longitude, latitude] = cellCenter(square);
    expect(longitude).toBeCloseTo(-74.45);
    expect(latitude).toBeCloseTo(46.25);
  });
});
