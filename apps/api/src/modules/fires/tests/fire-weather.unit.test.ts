import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import {
  FireWeatherSelectionSchema,
  type CurrentRegionalWeather,
  type FireWeatherSelection,
} from '@spyro/contracts';
import { getRegionalWeatherAt } from '../../weather/service.js';
import { createTestApp } from '../../../../test/support/test-app.js';
import { AppError } from '../../../platform/errors/index.js';
import { resolveFireWeatherSnapshot, validateFireWeatherSnapshot } from '../service.js';

const app = createTestApp();

const regionalWeather: CurrentRegionalWeather = {
  observedAt: '2026-11-25T18:00:00.000Z',
  temperature: 18.5,
  humidity: 45,
  windSpeed: 12,
  windDirection: 270,
};

const historicalSelection: FireWeatherSelection = {
  temperature: { source: 'historical' },
  humidity: { source: 'historical' },
  wind: { source: 'historical' },
};

afterEach(() => {
  vi.useRealTimers();
});

describe('current regional weather API', () => {
  it('keeps the existing current-weather endpoint on the same regional resolver', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(regionalWeather.observedAt));

    const response = await request(app).get('/api/weather/current');

    expect(response.status).toBe(200);
    expect(response.body).toEqual(getRegionalWeatherAt());
  });
});

describe('fire weather snapshot resolution', () => {
  it('accepts a snapshot whose historical values still match the regional profile', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(regionalWeather.observedAt));
    const snapshot = resolveFireWeatherSnapshot(historicalSelection, getRegionalWeatherAt());

    expect(validateFireWeatherSnapshot(snapshot)).toEqual(snapshot);
  });

  it('rejects a snapshot with modified historical values', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(regionalWeather.observedAt));
    const snapshot = resolveFireWeatherSnapshot(historicalSelection, getRegionalWeatherAt());

    expect(() =>
      validateFireWeatherSnapshot({ ...snapshot, temperature: snapshot.temperature + 1 }),
    ).toThrowError(
      expect.objectContaining({
        code: 'VALIDATION_ERROR',
        statusCode: 400,
        details: { mismatchedMeasurements: ['temperature'] },
      }),
    );
  });

  it('requires custom values only for historical measurements that are unavailable', () => {
    const selection: FireWeatherSelection = FireWeatherSelectionSchema.parse({
      ...historicalSelection,
      temperature: { source: 'custom', valueC: 20 },
    });
    const regionalWithMissingValues = {
      ...regionalWeather,
      temperature: null,
      humidity: null,
      windDirection: null,
    };

    expect(() => resolveFireWeatherSnapshot(selection, regionalWithMissingValues)).toThrowError(
      expect.objectContaining({
        code: 'FIRE_WEATHER_UNAVAILABLE',
        statusCode: 422,
        details: { unavailable: ['humidity', 'wind direction'] },
      }),
    );
  });

  it('uses custom replacements even when the regional value is unavailable', () => {
    const selection: FireWeatherSelection = {
      ...historicalSelection,
      temperature: { source: 'custom', valueC: 20 },
    };
    const snapshot = resolveFireWeatherSnapshot(selection, {
      ...regionalWeather,
      temperature: null,
    });

    expect(snapshot.temperature).toBe(20);
    expect(snapshot.sources.temperature).toBe('custom');
  });

  it('reports the unavailable measurements with an actionable API error', () => {
    let thrown: unknown;
    try {
      resolveFireWeatherSnapshot(historicalSelection, {
        ...regionalWeather,
        temperature: null,
        windSpeed: null,
        windDirection: null,
      });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(AppError);
    expect(thrown).toMatchObject({
      code: 'FIRE_WEATHER_UNAVAILABLE',
      statusCode: 422,
      message: expect.stringContaining('temperature, wind speed, wind direction'),
      details: { unavailable: ['temperature', 'wind speed', 'wind direction'] },
    });
  });
});
