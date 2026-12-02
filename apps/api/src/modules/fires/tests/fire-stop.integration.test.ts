import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { createTestApp } from '../../../../test/support/test-app.js';

const simulationId = '550e8400-e29b-41d4-a716-446655440000';
let upstream: Server | undefined;

async function respond(status: number, body: unknown) {
  upstream = createServer((_req, res) => {
    res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  });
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

describe('fire stop HTTP boundary', () => {
  it('rejects an invalid simulation identifier before contacting the runner', async () => {
    const response = await request(createTestApp()).post('/api/fires/not-a-uuid/stop');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('keeps the runner refusal for an unknown simulation', async () => {
    await respond(404, { error: { code: 'SIMULATION_NOT_FOUND', message: 'Unknown fire' } });
    const response = await request(createTestApp()).post(`/api/fires/${simulationId}/stop`);
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('SIMULATION_NOT_FOUND');
  });

  it.each([
    { status: 503, body: { error: { code: 'INTERNAL_ERROR', message: 'Unavailable' } } },
    { status: 201, body: { simulationId } },
    { status: 200, body: {} },
    { status: 200, body: { simulationId: 'invalid' } },
    { status: 200, body: { simulationId: '550e8400-e29b-41d4-a716-446655440001' } },
  ])(
    'does not confirm an upstream stop with status $status and body $body',
    async ({ status, body }) => {
      await respond(status, body);
      const response = await request(createTestApp())
        .post(`/api/fires/${simulationId}/stop`)
        .set('x-request-id', 'stop-unconfirmed');
      expect(response.status).toBe(503);
      expect(response.body.error).toMatchObject({
        code: 'INTERNAL_ERROR',
        requestId: 'stop-unconfirmed',
      });
      expect(response.body.simulationId).toBeUndefined();
    },
  );
});
