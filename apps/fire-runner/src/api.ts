import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import {
  FireIgnitionCommandSchema,
  FireCombustionBatchResponseSchema,
  FireSimulationIdSchema,
  type FireCombustion,
  type FireStartResponse,
  type FireStopResponse,
} from '@spyro/contracts';
import { FireCommandError, FireSimulation, type FireRunnerConfig } from './runner.js';
import type { FireGrid } from './grid.js';
import type { Logger } from 'pino';

export function createFireRunnerRuntime(config: FireRunnerConfig, grid: FireGrid, logger: Logger) {
  const simulation = new FireSimulation(config, grid);
  let persistence: Promise<void> | undefined;

  function persistPending(requestId: string): Promise<void> {
    if (persistence) return persistence;
    if (simulation.pendingCombustions.length === 0) return Promise.resolve();
    persistence = persistBatches(requestId).finally(() => {
      persistence = undefined;
    });
    return persistence;
  }

  async function persistBatches(requestId: string) {
    let items = simulation.pendingCombustions.slice(0, 500);
    while (items.length > 0) {
      await persistCombustions(items, requestId);
      items = simulation.pendingCombustions.slice(0, 500);
    }
  }

  async function persistCombustions(items: FireCombustion[], requestId: string) {
    const response = await fetch(`${config.apiBaseUrl.replace(/\/$/, '')}/api/fires/combustions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-request-id': requestId },
      body: JSON.stringify({ items }),
      signal: AbortSignal.timeout(5000),
    });
    if (response.status !== 201)
      throw new Error(`Combustion persistence failed: HTTP ${response.status}`);
    const ack = FireCombustionBatchResponseSchema.parse(await response.json());
    if (ack.simulationId !== items[0].simulationId || ack.processedCount > items.length) {
      throw new Error('Invalid combustion acknowledgement');
    }
    simulation.confirmCombustions(
      items[0].simulationId,
      items.map((item) => item.cellId),
    );
  }

  const server = createServer(async (req, res) => {
    const header = req.headers['x-request-id'];
    const requestId = typeof header === 'string' ? header : randomUUID();
    res.setHeader('x-request-id', requestId);
    res.setHeader('Content-Type', 'application/json');
    try {
      if (req.method === 'GET' && req.url === '/fires/current') {
        res.writeHead(200).end(JSON.stringify(simulation.currentFire));
        return;
      }
      const stopRoute = req.method === 'POST' && /^\/fires\/([^/]+)\/stop$/.exec(req.url ?? '');
      if (stopRoute) {
        const simulationId = FireSimulationIdSchema.parse(stopRoute[1]);
        if (simulation.requestStop(simulationId)) {
          await persistPending(requestId);
          simulation.confirmStop(simulationId);
        }
        const result: FireStopResponse = { simulationId };
        res.writeHead(200).end(JSON.stringify(result));
        return;
      }
      if (req.method !== 'POST' || req.url !== '/fires') {
        throw new FireCommandError('SIMULATION_NOT_FOUND', 404, 'Unknown fire runner route.');
      }
      let size = 0;
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 16384) throw new FireCommandError('VALIDATION_ERROR', 413, 'Command too large.');
        chunks.push(Buffer.from(chunk));
      }
      let input: unknown;
      try {
        input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        throw new FireCommandError('VALIDATION_ERROR', 400, 'Invalid JSON command.');
      }
      const command = FireIgnitionCommandSchema.parse(input);
      const combustion = simulation.ignite(command.cellId, command.weather);
      await persistPending(requestId);
      const result: FireStartResponse = {
        simulationId: combustion.simulationId,
        ignitionCellId: command.cellId,
        ignitedAt: combustion.ignitedAt,
        weather: command.weather,
      };
      res.writeHead(201).end(JSON.stringify(result));
    } catch (err) {
      const expected = err instanceof FireCommandError;
      const invalid = err instanceof ZodError;
      if (!expected && !invalid) logger.error({ err, requestId }, 'Fire command is unconfirmed');
      res.writeHead(expected ? err.statusCode : invalid ? 400 : 503).end(
        JSON.stringify({
          error: {
            code: expected ? err.code : invalid ? 'VALIDATION_ERROR' : 'INTERNAL_ERROR',
            message: expected
              ? err.message
              : invalid
                ? 'Invalid fire command.'
                : 'Unable to confirm fire persistence.',
            requestId,
          },
        }),
      );
    }
  });
  server.requestTimeout = 5000;

  return {
    server,
    async tick() {
      // Pending facts are bounded by the loaded grid, with one request in flight.
      await persistPending(randomUUID());
      const state = simulation.step();
      await persistPending(randomUUID());
      return state;
    },
  };
}
