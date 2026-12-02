import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import pino from 'pino';
import {
  FireCurrentResponseSchema,
  FireStartResponseSchema,
  FireStopResponseSchema,
  type FireCombustion,
  type FireCell,
} from '@spyro/contracts';
import { createFireRunnerRuntime } from '../src/api.js';
import { loadFireRunnerConfig } from '../src/runner.js';
import { FireGrid } from '../src/grid.js';
import { landCell, waterCell, weatherSnapshot } from './fixtures.js';

const servers: Server[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections();
        }),
    ),
  );
});

async function listen(server: Server) {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function setup(
  onPersist?: (item: FireCombustion, attempt: number) => Promise<number>,
  cells: FireCell[] = [landCell, waterCell],
) {
  const received: FireCombustion[] = [];
  const batches: FireCombustion[][] = [];
  const stored = new Set<string>();
  const apiUrl = await listen(
    createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      const { items } = JSON.parse(body);
      received.push(...items);
      batches.push(items);
      let processedCount = 0;
      for (const item of items) {
        const key = `${item.simulationId}:${item.cellId}`;
        if (!stored.has(key)) processedCount += 1;
        stored.add(key);
      }
      const status = (await onPersist?.(items[0], batches.length)) ?? 201;
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          simulationId: items[0].simulationId,
          processedCount,
          ingestedAt: new Date().toISOString(),
        }),
      );
    }),
  );
  const runtime = createFireRunnerRuntime(
    loadFireRunnerConfig({ API_BASE_URL: apiUrl }),
    new FireGrid(cells),
    pino({ level: 'silent' }),
  );
  const url = await listen(runtime.server);
  const start = (body: unknown = { cellId: 'land', weather: weatherSnapshot }) =>
    fetch(`${url}/fires`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-request-id': 'start-test' },
      body: JSON.stringify(body),
    });
  return { runtime, start, received, url, apiUrl, batches };
}

describe('fire runner HTTP commands', () => {
  it('stops once and accepts concurrent or delayed retries without stopping a newer fire', async () => {
    const { start, url } = await setup();
    const first = FireStartResponseSchema.parse(await (await start()).json());
    const stop = (id: string) =>
      fetch(`${url}/fires/${id}/stop`, {
        method: 'POST',
        headers: { 'x-request-id': 'stop-test' },
      });
    const responses = await Promise.all([stop(first.simulationId), stop(first.simulationId)]);
    for (const response of responses) {
      expect(response.status).toBe(200);
      expect(response.headers.get('x-request-id')).toBe('stop-test');
      expect(FireStopResponseSchema.parse(await response.json())).toEqual({
        simulationId: first.simulationId,
      });
    }

    const second = FireStartResponseSchema.parse(await (await start()).json());
    expect(second.simulationId).not.toBe(first.simulationId);
    expect((await stop(first.simulationId)).status).toBe(200);
    expect((await stop('550e8400-e29b-41d4-a716-446655440000')).status).toBe(404);
    expect((await stop('invalid')).status).toBe(400);
    expect(await (await fetch(`${url}/fires/current`)).json()).toEqual({
      status: 'active',
      fire: second,
    });
  });

  it('freezes propagation during an in-flight persistence failure and completes after a successful retry', async () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    let release!: () => void;
    let entered!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const persisting = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const cells = Array.from({ length: 3 }, (_, column) => ({
      ...landCell,
      cellId: `cell-${column}`,
      column,
    }));
    const { start, url, runtime, received, batches } = await setup(async (_item, attempt) => {
      if (attempt === 2) {
        entered();
        await gate;
        return 503;
      }
      return 201;
    }, cells);
    const first = FireStartResponseSchema.parse(
      await (await start({ cellId: 'cell-0', weather: weatherSnapshot })).json(),
    );
    clock.mockReturnValue(now + 4000);
    const tick = runtime.tick();
    const failedTick = expect(tick).rejects.toThrow('HTTP 503');
    await persisting;
    const stopReceived = new Promise<void>((resolve) =>
      runtime.server.once('request', () => resolve()),
    );
    const stopping = fetch(`${url}/fires/${first.simulationId}/stop`, { method: 'POST' });
    try {
      await stopReceived;
    } finally {
      release();
    }
    expect((await stopping).status).toBe(503);
    await failedTick;
    expect((await start({ cellId: 'cell-0', weather: weatherSnapshot })).status).toBe(409);

    clock.mockReturnValue(now + 100000);
    expect((await runtime.tick()).changedCellsCount).toBe(0);
    expect(batches).toHaveLength(3);
    expect(batches[2]).toEqual(batches[1]);
    expect(received.map((item) => item.cellId)).toEqual(['cell-0', 'cell-1', 'cell-1']);
    expect(
      (await fetch(`${url}/fires/${first.simulationId}/stop`, { method: 'POST' })).status,
    ).toBe(200);
    expect((await start({ cellId: 'cell-0', weather: weatherSnapshot })).status).toBe(201);
  });

  it('reports idle, starting, active and completed fire states over HTTP', async () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    let release!: () => void;
    let entered!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const persisting = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const { start, url, runtime, received } = await setup(async () => {
      entered();
      await gate;
      return 201;
    });
    const current = async () => {
      const response = await fetch(`${url}/fires/current`, {
        headers: { 'x-request-id': 'current-test' },
      });
      expect(response.status).toBe(200);
      expect(response.headers.get('x-request-id')).toBe('current-test');
      return FireCurrentResponseSchema.parse(await response.json());
    };

    expect(await current()).toEqual({ status: 'idle' });
    expect(received).toEqual([]);
    const pendingStart = start();
    try {
      await persisting;
      expect(await current()).toEqual({ status: 'starting' });
    } finally {
      release();
    }
    const started = await pendingStart;
    expect(started.status).toBe(201);
    const fire = FireStartResponseSchema.parse(await started.json());
    expect(await current()).toEqual({ status: 'active', fire });

    clock.mockReturnValue(now + 10000);
    await runtime.tick();
    expect(await current()).toEqual({ status: 'idle' });
    expect(received).toHaveLength(1);
  });

  it('persists propagated cells in batches of at most 500 and retries the failed batch unchanged', async () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    const cells = Array.from({ length: 600 }, (_, column) => ({
      ...landCell,
      cellId: `cell-${column}`,
      column,
    }));
    const { runtime, start, batches } = await setup(
      async (_item, attempt) => (attempt === 3 ? 503 : 201),
      cells,
    );
    expect((await start({ cellId: 'cell-0', weather: weatherSnapshot })).status).toBe(201);
    clock.mockReturnValue(now + 600 * 4000 + 10000);
    await expect(runtime.tick()).rejects.toThrow('HTTP 503');
    expect(batches.map((batch) => batch.length)).toEqual([1, 500, 99]);
    expect((await start({ cellId: 'cell-0', weather: weatherSnapshot })).status).toBe(409);
    expect((await runtime.tick()).burningCount).toBe(0);
    expect(batches.map((batch) => batch.length)).toEqual([1, 500, 99, 99]);
    expect(batches[3]).toEqual(batches[2]);
    expect(
      new Set(
        batches
          .slice(0, 3)
          .flat()
          .map((item) => item.cellId),
      ).size,
    ).toBe(600);
    expect((await start({ cellId: 'cell-0', weather: weatherSnapshot })).status).toBe(201);
  });
  it('confirms only after persistence and rejects another active fire', async () => {
    const { start, received, runtime } = await setup();
    const result = await start();
    expect(result.status).toBe(201);
    expect(result.headers.get('x-request-id')).toBe('start-test');
    expect(FireStartResponseSchema.parse(await result.json())).toMatchObject({
      simulationId: received[0].simulationId,
      ignitionCellId: 'land',
      ignitedAt: received[0].ignitedAt,
      weather: weatherSnapshot,
    });
    expect((await runtime.tick()).burningCount).toBe(1);
    expect((await start()).status).toBe(409);
    expect(received).toHaveLength(1);
  });

  it('reserves before awaiting persistence, so concurrent starts cannot both succeed', async () => {
    let release!: () => void;
    let entered!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const persisted = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const { start, received } = await setup(async () => {
      entered();
      await gate;
      return 201;
    });
    const first = start();
    try {
      await persisted;
      expect((await start()).status).toBe(409);
      expect(received).toHaveLength(1);
    } finally {
      release();
    }
    expect((await first).status).toBe(201);
  });

  it('retains the same facts after a failed ACK and retries them on a tick', async () => {
    const { start, received, runtime } = await setup(async (_item, attempt) =>
      attempt === 1 ? 503 : 201,
    );
    expect((await start()).status).toBe(503);
    expect((await start()).status).toBe(409);
    expect((await runtime.tick()).burningCount).toBe(1);
    expect(received).toHaveLength(2);
    expect(received[1]).toEqual(received[0]);
    expect((await start()).status).toBe(409);
  });

  it.each([
    [{}, 400],
    [{ cellId: '' }, 400],
    [{ cellId: 'water', weather: weatherSnapshot }, 422],
    [{ cellId: 'missing', weather: weatherSnapshot }, 422],
  ])('rejects invalid commands before persistence: %j', async (body, status) => {
    const { start, received } = await setup();
    const response = await start(body);
    expect(response.status).toBe(status);
    expect(received).toEqual([]);
  });

  it('rejects malformed JSON', async () => {
    const { url, received } = await setup();
    expect((await fetch(`${url}/fires`, { method: 'POST', body: '{' })).status).toBe(400);
    expect(received).toEqual([]);
  });

  it('does not confirm persistence when the API cannot be reached', async () => {
    const { start, apiUrl } = await setup();
    const apiServer = servers.find(
      (server) => `http://127.0.0.1:${(server.address() as AddressInfo).port}` === apiUrl,
    )!;
    await new Promise<void>((resolve) => apiServer.close(() => resolve()));
    const response = await start();
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: 'INTERNAL_ERROR' } });
    expect((await start()).status).toBe(409);
  });
});
