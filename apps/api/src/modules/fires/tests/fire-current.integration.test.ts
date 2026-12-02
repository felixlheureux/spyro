import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { FireCurrentResponseSchema } from '@spyro/contracts';
import { createTestApp } from '../../../../test/support/test-app.js';

let upstream: Server | undefined;

async function listen(handler: RequestListener) {
  upstream = createServer(handler);
  await new Promise<void>((resolve) => upstream!.listen(0, '127.0.0.1', resolve));
  vi.stubEnv(
    'FIRE_RUNNER_BASE_URL',
    `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`,
  );
}

afterEach(async () => {
  if (upstream) {
    await new Promise<void>((resolve) => {
      upstream!.close(() => resolve());
      upstream!.closeAllConnections();
    });
    upstream = undefined;
  }
  vi.unstubAllEnvs();
});

const fire = {
  simulationId: '550e8400-e29b-41d4-a716-446655440000',
  ignitionCellId: 'example-grid-v1:0:0',
  ignitedAt: '2026-11-11T12:00:00.000Z',
  weather: {
    observedAt: '2026-11-11T12:00:00.000Z',
    temperature: 18.5,
    humidity: 45,
    windSpeed: 12,
    windDirection: 270,
    sources: {
      temperature: 'historical',
      humidity: 'historical',
      wind: 'historical',
    },
  },
};

describe('current fire HTTP boundary', () => {
  it.each([{ status: 'idle' }, { status: 'starting' }, { status: 'active', fire }])(
    'returns the runner status $status and forwards the request identifier',
    async (body) => {
      let upstreamRequest: unknown;
      await listen((req, res) => {
        upstreamRequest = {
          method: req.method,
          url: req.url,
          requestId: req.headers['x-request-id'],
        };
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
      });

      const response = await request(createTestApp())
        .get('/api/fires/current')
        .set('x-request-id', 'current-fire-test');

      expect(response.status).toBe(200);
      expect(FireCurrentResponseSchema.parse(response.body)).toEqual(body);
      expect(response.headers['x-request-id']).toBe('current-fire-test');
      expect(upstreamRequest).toEqual({
        method: 'GET',
        url: '/fires/current',
        requestId: 'current-fire-test',
      });
    },
  );

  it.each([
    { name: 'HTTP error', status: 503, body: JSON.stringify({ status: 'idle' }) },
    { name: 'unexpected success status', status: 201, body: JSON.stringify({ status: 'idle' }) },
    { name: 'malformed JSON', status: 200, body: '{' },
    { name: 'missing status', status: 200, body: '{}' },
    { name: 'missing active metadata', status: 200, body: JSON.stringify({ status: 'active' }) },
    {
      name: 'invalid simulation identifier',
      status: 200,
      body: JSON.stringify({ status: 'active', fire: { ...fire, simulationId: 'invalid' } }),
    },
  ])('reports 503 instead of idle for an upstream $name', async ({ status, body }) => {
    await listen((_req, res) => {
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(body);
    });

    const response = await request(createTestApp())
      .get('/api/fires/current')
      .set('x-request-id', 'current-fire-error');

    expect(response.status).toBe(503);
    expect(response.body.error).toMatchObject({
      code: 'INTERNAL_ERROR',
      requestId: 'current-fire-error',
    });
    expect(response.body.status).toBeUndefined();
  });

  it('reports 503 when the runner cannot be reached', async () => {
    await listen((_req, res) => res.end());
    await new Promise<void>((resolve) => upstream!.close(() => resolve()));

    const response = await request(createTestApp()).get('/api/fires/current');

    expect(response.status).toBe(503);
    expect(response.body.error).toMatchObject({
      code: 'INTERNAL_ERROR',
      requestId: expect.any(String),
    });
  });

  it('reports 503 when the runner does not answer within the timeout', async () => {
    await listen(() => {});

    const response = await request(createTestApp()).get('/api/fires/current');

    expect(response.status).toBe(503);
    expect(response.body.error).toMatchObject({
      code: 'INTERNAL_ERROR',
      requestId: expect.any(String),
    });
  }, 10000);
});
