import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MutationObserver, QueryClient, QueryObserver } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import type {
  FireGridResponse,
  FireStartRequest,
  FireStartResponse,
  FireWeatherSnapshot,
} from '@spyro/contracts';
import { api, ApiError } from '@/api';

const grid: FireGridResponse = {
  cells: [
    {
      cellId: 'example-grid-v1:0:0',
      column: 0,
      row: 0,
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
      isWater: false,
    },
    {
      cellId: 'example-grid-v1:1:0',
      column: 1,
      row: 0,
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-74.4995, 46.2],
            [-74.499, 46.2],
            [-74.499, 46.2005],
            [-74.4995, 46.2005],
            [-74.4995, 46.2],
          ],
        ],
      },
      isWater: true,
    },
  ],
};

const startWeather: FireWeatherSnapshot = {
  observedAt: '2026-11-14T12:00:00.000Z',
  temperature: 18.5,
  humidity: 45,
  windSpeed: 12,
  windDirection: 270,
  sources: {
    temperature: 'historical',
    humidity: 'historical',
    wind: 'historical',
  },
};

const startRequest: FireStartRequest = {
  ignitionPoint: {
    type: 'Point',
    coordinates: [-74.49975, 46.20025],
  },
  weather: startWeather,
};

const startResponse: FireStartResponse = {
  simulationId: '550e8400-e29b-41d4-a716-446655440000',
  ignitionCellId: 'example-grid-v1:0:0',
  ignitedAt: '2026-11-14T12:00:00.000Z',
  weather: startWeather,
};

const server = setupServer(
  http.get('/api/fires/current', () => HttpResponse.json({ status: 'idle' })),
  http.get('/api/fires/grid', () => HttpResponse.json(grid)),
  http.get('/api/fires/grid/outline', () => HttpResponse.json({ geometry: null })),
  http.post('/api/fires', () => HttpResponse.json(startResponse, { status: 201 })),
);

let queryClient: QueryClient;

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
});

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false, gcTime: 0 },
    },
  });
});

afterEach(() => {
  queryClient.clear();
  server.resetHandlers();
});

afterAll(() => {
  server.close();
});

describe('Fires API', () => {
  it('neutralizes only the ended fire in discovery while preserving its cached history', async () => {
    queryClient.setQueryDefaults(['fires'], { gcTime: Infinity });
    const currentKey = ['fires', 'current'];
    const stateKey = ['fires', 'state', startResponse.simulationId];
    const snapshot = { simulationId: startResponse.simulationId, cells: [] };
    queryClient.setQueryData(currentKey, { status: 'active', fire: startResponse });
    queryClient.setQueryData(stateKey, snapshot);
    server.use(
      http.post('/api/fires/:simulationId/stop', ({ params }) =>
        HttpResponse.json({ simulationId: params.simulationId }),
      ),
    );
    const mutation = new MutationObserver(queryClient, api.fires.stop());

    await mutation.mutate(startResponse.simulationId);

    expect(queryClient.getQueryData(currentKey)).toEqual({ status: 'idle' });
    expect(queryClient.getQueryData(stateKey)).toEqual(snapshot);
  });

  it('preserves a newer fire already cached before an older end acknowledgement', async () => {
    queryClient.setQueryDefaults(['fires'], { gcTime: Infinity });
    const nextFire: FireStartResponse = {
      ...startResponse,
      simulationId: '550e8400-e29b-41d4-a716-446655440001',
    };
    queryClient.setQueryData(['fires', 'current'], { status: 'active', fire: nextFire });
    server.use(
      http.post('/api/fires/:simulationId/stop', ({ params }) =>
        HttpResponse.json({ simulationId: params.simulationId }),
      ),
    );
    const mutation = new MutationObserver(queryClient, api.fires.stop());

    await mutation.mutate(startResponse.simulationId);

    expect(queryClient.getQueryData(['fires', 'current'])).toEqual({
      status: 'active',
      fire: nextFire,
    });
  });

  it('stops the requested UUID, cancels stale discovery and discovers a newer fire without clearing history', async () => {
    queryClient.setQueryDefaults(['fires'], { gcTime: Infinity });
    const nextFire: FireStartResponse = {
      ...startResponse,
      simulationId: '550e8400-e29b-41d4-a716-446655440001',
    };
    const stateKey = ['fires', 'state', startResponse.simulationId];
    const snapshot = {
      simulationId: startResponse.simulationId,
      asOf: '2026-11-14T12:00:05.000Z',
      cells: [],
    };
    queryClient.setQueryData(stateKey, snapshot);
    let discoveryCount = 0;
    let requestedStop: string | undefined;
    let discoveryAborted = false;
    let releaseDiscovery!: () => void;
    let discoveryEntered!: () => void;
    let discoveryReturned!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseDiscovery = resolve;
    });
    const entered = new Promise<void>((resolve) => {
      discoveryEntered = resolve;
    });
    const returned = new Promise<void>((resolve) => {
      discoveryReturned = resolve;
    });
    server.use(
      http.get('/api/fires/current', async ({ request }) => {
        discoveryCount += 1;
        if (discoveryCount === 1) {
          request.signal.addEventListener('abort', () => {
            discoveryAborted = true;
          });
          discoveryEntered();
          await gate;
          discoveryReturned();
          return HttpResponse.json({ status: 'active', fire: startResponse });
        }
        return HttpResponse.json({ status: 'active', fire: nextFire });
      }),
      http.post('/api/fires/:simulationId/stop', ({ params }) => {
        requestedStop = String(params.simulationId);
        return HttpResponse.json({ simulationId: params.simulationId });
      }),
    );
    const discovery = new QueryObserver(queryClient, api.fires.current());
    const unsubscribe = discovery.subscribe(() => {});
    try {
      await entered;
      const mutation = new MutationObserver(queryClient, api.fires.stop());

      expect(await mutation.mutate(startResponse.simulationId)).toEqual({
        simulationId: startResponse.simulationId,
      });
      expect(requestedStop).toBe(startResponse.simulationId);
      expect(discoveryAborted).toBe(true);
      expect(queryClient.getQueryData(['fires', 'current'])).toEqual({
        status: 'active',
        fire: nextFire,
      });
      expect(queryClient.getQueryData(stateKey)).toEqual(snapshot);
      expect(queryClient.getQueryState(stateKey)?.isInvalidated).toBe(true);

      releaseDiscovery();
      await returned;
      expect(queryClient.getQueryData(['fires', 'current'])).toEqual({
        status: 'active',
        fire: nextFire,
      });
    } finally {
      releaseDiscovery();
      unsubscribe();
    }
  });

  it('rejects an invalid stop UUID before sending a command', async () => {
    let commands = 0;
    server.use(
      http.post('/api/fires/:simulationId/stop', () => {
        commands += 1;
        return HttpResponse.json({ simulationId: startResponse.simulationId });
      }),
    );
    const mutation = new MutationObserver(queryClient, api.fires.stop());

    await expect(mutation.mutate('not-a-uuid')).rejects.toMatchObject({ name: 'ZodError' });
    expect(commands).toBe(0);
  });

  it('rejects a stop acknowledgement for another simulation', async () => {
    server.use(
      http.post('/api/fires/:simulationId/stop', () =>
        HttpResponse.json({
          simulationId: '550e8400-e29b-41d4-a716-446655440001',
        }),
      ),
    );
    const mutation = new MutationObserver(queryClient, api.fires.stop());

    await expect(mutation.mutate(startResponse.simulationId)).rejects.toMatchObject({
      name: 'Error',
      message: 'Fire stop response did not match the requested simulation.',
    });
    expect(mutation.getCurrentResult().isSuccess).toBe(false);
  });

  it.each([403, 404, 409, 503])(
    'preserves HTTP %i when a stop cannot be confirmed',
    async (status) => {
      server.use(
        http.post('/api/fires/:simulationId/stop', () =>
          HttpResponse.json(
            {
              error: { code: 'INTERNAL_ERROR', message: 'Stop not confirmed.' },
            },
            { status },
          ),
        ),
      );
      const mutation = new MutationObserver(queryClient, api.fires.stop());

      await expect(mutation.mutate(startResponse.simulationId)).rejects.toMatchObject({
        name: 'ApiError',
        status,
      });
      expect(mutation.getCurrentResult().isSuccess).toBe(false);
    },
  );

  it('does not retry a stop automatically after a network failure', async () => {
    let commands = 0;
    queryClient.setDefaultOptions({
      mutations: { retry: 2, retryDelay: 0, gcTime: 0 },
    });
    server.use(
      http.post('/api/fires/:simulationId/stop', () => {
        commands += 1;
        return HttpResponse.error();
      }),
    );
    const mutation = new MutationObserver(queryClient, api.fires.stop());

    await expect(mutation.mutate(startResponse.simulationId)).rejects.toThrow();
    expect(commands).toBe(1);
  });

  it('loads and caches the confirmed current fire', async () => {
    const current = { status: 'active', fire: startResponse };
    server.use(http.get('/api/fires/current', () => HttpResponse.json(current)));

    const result = await queryClient.fetchQuery(api.fires.current());

    expect(result).toEqual(current);
    expect(queryClient.getQueryData(['fires', 'current'])).toEqual(current);
  });

  it('rejects an active current fire response without confirmation metadata', async () => {
    server.use(http.get('/api/fires/current', () => HttpResponse.json({ status: 'active' })));

    await expect(queryClient.fetchQuery(api.fires.current())).rejects.toMatchObject({
      name: 'ZodError',
    });
    expect(queryClient.getQueryData(['fires', 'current'])).toBeUndefined();
  });

  it('preserves a discovery error instead of treating an unavailable runner as idle', async () => {
    server.use(
      http.get('/api/fires/current', () =>
        HttpResponse.json(
          { error: { code: 'INTERNAL_ERROR', message: 'Current fire could not be confirmed.' } },
          { status: 503 },
        ),
      ),
    );

    await expect(queryClient.fetchQuery(api.fires.current())).rejects.toMatchObject({
      name: 'ApiError',
      code: 'INTERNAL_ERROR',
      status: 503,
    });
    expect(queryClient.getQueryData(['fires', 'current'])).toBeUndefined();
  });

  it('reloads the current fire after a conflict without repeating the start command', async () => {
    let discoveryCount = 0;
    let startCount = 0;
    server.use(
      http.get('/api/fires/current', () => {
        discoveryCount += 1;
        return HttpResponse.json(
          discoveryCount === 1 ? { status: 'idle' } : { status: 'active', fire: startResponse },
        );
      }),
      http.post('/api/fires', () => {
        startCount += 1;
        return HttpResponse.json(
          { error: { code: 'CONFLICT', message: 'A fire is already active.' } },
          { status: 409 },
        );
      }),
    );
    const discovery = new QueryObserver(queryClient, api.fires.current());
    const unsubscribe = discovery.subscribe(() => {});

    try {
      await waitFor(() =>
        expect(queryClient.getQueryData(['fires', 'current'])).toEqual({ status: 'idle' }),
      );
      const mutation = new MutationObserver(queryClient, api.fires.start());

      await expect(mutation.mutate(startRequest)).rejects.toMatchObject({ status: 409 });

      expect(queryClient.getQueryData(['fires', 'current'])).toEqual({
        status: 'active',
        fire: startResponse,
      });
      expect(discoveryCount).toBe(2);
      expect(startCount).toBe(1);
    } finally {
      unsubscribe();
    }
  });

  it('aborts an older discovery after a start confirmation and keeps the new fire cached', async () => {
    const newFire: FireStartResponse = {
      ...startResponse,
      simulationId: '550e8400-e29b-41d4-a716-446655440001',
    };
    let discoveryAborted = false;
    let releaseDiscovery!: () => void;
    let discoveryEntered!: () => void;
    let discoveryReturned!: () => void;
    const discoveryGate = new Promise<void>((resolve) => {
      releaseDiscovery = resolve;
    });
    const entered = new Promise<void>((resolve) => {
      discoveryEntered = resolve;
    });
    const returned = new Promise<void>((resolve) => {
      discoveryReturned = resolve;
    });
    server.use(
      http.get('/api/fires/current', async ({ request }) => {
        request.signal.addEventListener('abort', () => {
          discoveryAborted = true;
        });
        discoveryEntered();
        await discoveryGate;
        discoveryReturned();
        return HttpResponse.json({ status: 'active', fire: startResponse });
      }),
      http.post('/api/fires', () => HttpResponse.json(newFire, { status: 201 })),
    );
    const discovery = new QueryObserver(queryClient, api.fires.current());
    const unsubscribe = discovery.subscribe(() => {});

    try {
      await entered;
      const mutation = new MutationObserver(queryClient, api.fires.start());

      expect(await mutation.mutate(startRequest)).toEqual(newFire);
      expect(discoveryAborted).toBe(true);
      expect(queryClient.getQueryData(['fires', 'current'])).toEqual({
        status: 'active',
        fire: newFire,
      });

      releaseDiscovery();
      await returned;
      expect(queryClient.getQueryData(['fires', 'current'])).toEqual({
        status: 'active',
        fire: newFire,
      });
    } finally {
      releaseDiscovery();
      unsubscribe();
    }
  });

  it('loads the fire grid and caches its validated cells', async () => {
    const result = await queryClient.fetchQuery(api.fires.grid());

    expect(result).toEqual(grid);
    expect(queryClient.getQueryData(['fires', 'grid'])).toEqual(grid);
  });

  it('rejects an invalid fire grid response without caching it', async () => {
    server.use(
      http.get('/api/fires/grid', () =>
        HttpResponse.json({
          cells: [{ ...grid.cells[0], isWater: 'false' }],
        }),
      ),
    );

    await expect(queryClient.fetchQuery(api.fires.grid())).rejects.toMatchObject({
      name: 'ZodError',
    });
    expect(queryClient.getQueryData(['fires', 'grid'])).toBeUndefined();
  });

  it('loads and reuses the validated grid outline without requesting all cells', async () => {
    const outline = {
      geometry: { type: 'MultiLineString', coordinates: grid.cells[0].geometry.coordinates },
    };
    let outlineRequests = 0;
    let gridRequests = 0;
    server.use(
      http.get('/api/fires/grid/outline', () => {
        outlineRequests += 1;
        return HttpResponse.json(outline);
      }),
      http.get('/api/fires/grid', () => {
        gridRequests += 1;
        return HttpResponse.json(grid);
      }),
    );

    expect(await queryClient.fetchQuery(api.fires.gridOutline())).toEqual(outline);
    expect(await queryClient.fetchQuery(api.fires.gridOutline())).toEqual(outline);
    expect(outlineRequests).toBe(1);
    expect(gridRequests).toBe(0);
  });

  it('accepts an absent outline and rejects invalid geometry', async () => {
    expect(await queryClient.fetchQuery(api.fires.gridOutline())).toEqual({ geometry: null });
    queryClient.removeQueries({ queryKey: api.fires.gridOutline().queryKey });
    server.use(
      http.get('/api/fires/grid/outline', () =>
        HttpResponse.json({ geometry: { type: 'Point', coordinates: [-74, 46] } }),
      ),
    );

    await expect(
      queryClient.fetchQuery({ ...api.fires.gridOutline(), retry: false }),
    ).rejects.toMatchObject({ name: 'ZodError' });
    expect(queryClient.getQueryData(api.fires.gridOutline().queryKey)).toBeUndefined();
  });

  it('posts the ignition coordinates as JSON and returns the confirmed fire', async () => {
    let receivedBody: unknown;
    let contentType: string | null = null;

    server.use(
      http.post('/api/fires', async ({ request }) => {
        receivedBody = await request.json();
        contentType = request.headers.get('Content-Type');
        return HttpResponse.json(startResponse, { status: 201 });
      }),
    );

    const mutation = new MutationObserver(queryClient, api.fires.start());
    const result = await mutation.mutate(startRequest);

    expect(receivedBody).toEqual(startRequest);
    expect(contentType).toBe('application/json');
    expect(result).toEqual(startResponse);
  });

  it('rejects invalid ignition coordinates before sending a request', async () => {
    let requestCount = 0;

    server.use(
      http.post('/api/fires', () => {
        requestCount += 1;
        return HttpResponse.json(startResponse, { status: 201 });
      }),
    );

    const mutation = new MutationObserver(queryClient, api.fires.start());
    const invalidRequest: FireStartRequest = {
      ignitionPoint: {
        type: 'Point',
        coordinates: [181, 46.20025],
      },
    };

    await expect(mutation.mutate(invalidRequest)).rejects.toMatchObject({ name: 'ZodError' });
    expect(requestCount).toBe(0);
  });

  it('rejects an invalid fire start confirmation', async () => {
    server.use(
      http.post('/api/fires', () =>
        HttpResponse.json({ ...startResponse, simulationId: 'not-a-uuid' }, { status: 201 }),
      ),
    );

    const mutation = new MutationObserver(queryClient, api.fires.start());

    await expect(mutation.mutate(startRequest)).rejects.toMatchObject({ name: 'ZodError' });
  });

  it('preserves the API error when the ignition location is rejected', async () => {
    server.use(
      http.post('/api/fires', () =>
        HttpResponse.json(
          {
            error: {
              code: 'INVALID_IGNITION_LOCATION',
              message: 'The ignition location was rejected.',
              details: { reason: 'rejected-location' },
            },
          },
          { status: 422 },
        ),
      ),
    );

    const mutation = new MutationObserver(queryClient, api.fires.start());
    const result = mutation.mutate(startRequest);

    await expect(result).rejects.toBeInstanceOf(ApiError);
    await expect(result).rejects.toMatchObject({
      code: 'INVALID_IGNITION_LOCATION',
      status: 422,
      message: 'The ignition location was rejected.',
      details: { reason: 'rejected-location' },
    });
  });

  it('preserves the API error when another fire is already active', async () => {
    server.use(
      http.post('/api/fires', () =>
        HttpResponse.json(
          { error: { code: 'CONFLICT', message: 'A fire is already active.' } },
          { status: 409 },
        ),
      ),
    );

    const mutation = new MutationObserver(queryClient, api.fires.start());
    const result = mutation.mutate(startRequest);

    await expect(result).rejects.toBeInstanceOf(ApiError);
    await expect(result).rejects.toMatchObject({
      code: 'CONFLICT',
      status: 409,
      message: 'A fire is already active.',
    });
  });

  it('preserves the API error when the fire runner is unavailable', async () => {
    server.use(
      http.post('/api/fires', () =>
        HttpResponse.json(
          { error: { code: 'INTERNAL_ERROR', message: 'The fire runner is unavailable.' } },
          { status: 503 },
        ),
      ),
    );

    const mutation = new MutationObserver(queryClient, api.fires.start());
    const result = mutation.mutate(startRequest);

    await expect(result).rejects.toBeInstanceOf(ApiError);
    await expect(result).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      status: 503,
      message: 'The fire runner is unavailable.',
    });
  });

  it('rediscovers a fire after a lost start response without replaying the command', async () => {
    let requestCount = 0;
    let discoveryCount = 0;
    queryClient.setDefaultOptions({
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: 2, retryDelay: 0, gcTime: 0 },
    });

    server.use(
      http.get('/api/fires/current', () => {
        discoveryCount += 1;
        return HttpResponse.json(
          requestCount === 0 ? { status: 'idle' } : { status: 'active', fire: startResponse },
        );
      }),
      http.post('/api/fires', () => {
        requestCount += 1;
        return HttpResponse.error();
      }),
    );

    const discovery = new QueryObserver(queryClient, api.fires.current());
    const unsubscribe = discovery.subscribe(() => {});
    try {
      await waitFor(() => expect(discovery.getCurrentResult().data).toEqual({ status: 'idle' }));
      const mutation = new MutationObserver(queryClient, api.fires.start());
      await expect(mutation.mutate(startRequest)).rejects.toThrow();
      expect(requestCount).toBe(1);
      expect(discoveryCount).toBe(2);
      expect(discovery.getCurrentResult().data).toEqual({ status: 'active', fire: startResponse });
    } finally {
      unsubscribe();
    }
  });
});
