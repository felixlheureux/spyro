import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { CurrentRegionalWeatherSchema } from '@spyro/contracts';
import { loadWeatherBaseline } from '@spyro/weather';
import { createTestApp } from '../../../../test/support/test-app.js';

describe('Weather Module Integration Flow', () => {
  const app = createTestApp();

  afterEach(() => {
    vi.useRealTimers();
  });

  it('GET /api/weather/current returns current weather matching the contract', async () => {
    const response = await request(app).get('/api/weather/current');

    expect(response.status).toBe(200);
    expect(() => CurrentRegionalWeatherSchema.parse(response.body)).not.toThrow();
  });

  it('GET /api/weather/current uses the request time as observedAt', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-28T18:30:00Z'));

    const response = await request(app).get('/api/weather/current');

    expect(response.status).toBe(200);
    expect(response.body.observedAt).toBe('2026-10-28T18:30:00.000Z');
  });

  it('GET /api/weather/current interpolates the historical baseline at the request time', async () => {
    // 18:30 UTC = 14:30 au Québec : à mi-chemin entre les observations de 14 h et de 15 h.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-30T18:30:00Z'));
    const baseline = await loadWeatherBaseline();

    const response = await request(app).get('/api/weather/current');

    expect(response.status).toBe(200);
    expect(response.body.temperature).toBeCloseTo(
      (baseline.observations[14].temperature + baseline.observations[15].temperature) / 2,
    );
  });

  it('GET /api/weather/current returns only the contract fields', async () => {
    const response = await request(app).get('/api/weather/current');

    expect(response.status).toBe(200);
    expect(Object.keys(response.body).sort()).toEqual([
      'humidity',
      'observedAt',
      'temperature',
      'windDirection',
      'windSpeed',
    ]);
  });
});
