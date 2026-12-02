import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

describe('Health & Readiness Endpoints', () => {
  const app = createApp();

  it('GET /api/health returns 200 with status ok and request id', async () => {
    const response = await request(app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('status', 'ok');
    expect(response.body).toHaveProperty('timestamp');
    expect(response.headers).toHaveProperty('x-request-id');
  });

  it('GET /api/ready returns 200 with status ready and database connected', async () => {
    const response = await request(app).get('/api/ready');

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('status', 'ready');
    expect(response.body).toHaveProperty('database', 'connected');
  });

  it('GET /api/ready returns 503 when database health check fails', async () => {
    const dbModule = await import('../src/platform/database/index.js');
    const spy = vi.spyOn(dbModule, 'checkDatabaseHealth').mockResolvedValueOnce(false);

    const response = await request(app).get('/api/ready');
    expect(response.status).toBe(503);
    expect(response.body).toHaveProperty('status', 'unhealthy');
    expect(response.body).toHaveProperty('database', 'disconnected');

    spy.mockRestore();
  });
});
