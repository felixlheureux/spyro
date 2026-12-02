import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FireCell } from '@spyro/contracts';
import { loadFireGrid } from '../src/grid.js';

const land: FireCell = {
  cellId: 'opaque-land-id',
  column: 0,
  row: 0,
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [-74.5, 46.1],
        [-74.4, 46.1],
        [-74.4, 46.2],
        [-74.5, 46.1],
      ],
    ],
  },
  isWater: false,
};
const water: FireCell = { ...land, cellId: 'opaque-water-id', column: 2, row: 1, isWater: true };

function respond(body: unknown, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('fire grid loading', () => {
  it('waits and loads the grid when the API becomes available after the runner starts', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('fetch failed: ECONNREFUSED'))
      .mockResolvedValue(new Response(JSON.stringify({ cells: [land] })));
    vi.stubGlobal('fetch', fetchMock);
    const loading = loadFireGrid('http://api.example').then(
      (grid) => ({ grid }),
      (error: unknown) => ({ error }),
    );
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await loading).toMatchObject({ grid: expect.objectContaining({ size: 1 }) });
  });
  it('loads the API grid and preserves land, water and sparse positions for in-memory lookup', async () => {
    const fetchMock = respond({ cells: [land, water] });
    const grid = await loadFireGrid('http://api.example/');

    expect(fetchMock).toHaveBeenCalledWith('http://api.example/api/fires/grid', {
      signal: expect.any(AbortSignal),
    });
    expect(grid.size).toBe(2);
    expect(grid.findById(land.cellId)).toEqual(land);
    expect(grid.findByPosition(2, 1)).toEqual(water);
    expect(grid.findById('missing')).toBeUndefined();
    expect(grid.findByPosition(1, 0)).toBeUndefined();
    expect(grid.findByPosition(1, 2)).toBeUndefined();
    expect(grid.findByPosition(-1, 0)).toBeUndefined();
    // Lookups use the loaded snapshot without more HTTP calls.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('loads more than 500 cells without applying the combustion write limit', async () => {
    respond({
      cells: Array.from({ length: 501 }, (_, column) => ({
        ...land,
        cellId: `cell-${column}`,
        column,
      })),
    });
    const grid = await loadFireGrid('http://api.example');
    expect(grid.size).toBe(501);
    expect(grid.findByPosition(500, 0)?.cellId).toBe('cell-500');
  });

  it('refuses an empty grid with the setup command', async () => {
    const fetchMock = respond({ cells: [] });
    await expect(loadFireGrid('http://api.example')).rejects.toThrow('pnpm db:seed:grid');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    { cells: [{ ...land, isWater: 'false' }] },
    { cells: [{ ...land, column: -1 }] },
    { cells: [land, { ...water, cellId: land.cellId }] },
    { cells: [land, { ...water, column: 0, row: 0 }] },
    { unexpected: [] },
  ])('rejects invalid API data: %j', async (body) => {
    const fetchMock = respond(body);
    await expect(loadFireGrid('http://api.example')).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not retry non-transient HTTP errors', async () => {
    const fetchMock = respond({ error: 'invalid request' }, 400);
    await expect(loadFireGrid('http://api.example')).rejects.toThrow('HTTP 400');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries a temporary 503 response and a timeout before loading the grid', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 503 }))
      .mockRejectedValueOnce(new DOMException('Request timed out', 'TimeoutError'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ cells: [land] })));
    vi.stubGlobal('fetch', fetchMock);
    const loading = loadFireGrid('http://api.example');
    await vi.advanceTimersByTimeAsync(1999);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect((await loading).size).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each(['network', 'HTTP 503'])(
    'stops after ten attempts on persistent %s failure',
    async (kind) => {
      vi.useFakeTimers();
      const fetchMock = vi
        .fn()
        .mockImplementation(() =>
          kind === 'network'
            ? Promise.reject(new TypeError('fetch failed'))
            : Promise.resolve(new Response('{}', { status: 503 })),
        );
      vi.stubGlobal('fetch', fetchMock);
      const loading = loadFireGrid('http://api.example').catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(9000);
      expect(fetchMock).toHaveBeenCalledTimes(10);
      expect(await loading).toBeInstanceOf(Error);
      expect(await loading).toMatchObject({
        message: expect.stringContaining(kind === 'network' ? 'fetch failed' : 'HTTP 503'),
      });
      await vi.advanceTimersByTimeAsync(10000);
      expect(fetchMock).toHaveBeenCalledTimes(10);
    },
  );

  it('rejects malformed JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{')));
    await expect(loadFireGrid('http://api.example')).rejects.toThrow(SyntaxError);
  });
});
