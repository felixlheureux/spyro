import { describe, expect, it } from 'vitest';
import { CurrentRegionalWeatherSchema } from '@spyro/contracts';

describe('Weather Module Unit Tests', () => {
  it('validates a correct current weather contract structure', () => {
    const rawWeather = {
      observedAt: '2026-10-28T18:30:00.000Z',
      temperature: 23.85,
      humidity: 43.5,
      windSpeed: 6,
      windDirection: 120,
    };

    const parsed = CurrentRegionalWeatherSchema.safeParse(rawWeather);
    expect(parsed.success).toBe(true);
  });

  it('accepts unavailable measurements as null', () => {
    const unavailableWeather = {
      observedAt: '2026-10-28T18:30:00.000Z',
      temperature: null,
      humidity: null,
      windSpeed: null,
      windDirection: null,
    };

    const parsed = CurrentRegionalWeatherSchema.safeParse(unavailableWeather);
    expect(parsed.success).toBe(true);
  });

  it('rejects current weather with humidity above 100', () => {
    const parsed = CurrentRegionalWeatherSchema.safeParse({
      observedAt: '2026-10-28T18:30:00.000Z',
      temperature: 20,
      humidity: 150,
      windSpeed: 5,
      windDirection: 180,
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects current weather with a negative wind speed', () => {
    const parsed = CurrentRegionalWeatherSchema.safeParse({
      observedAt: '2026-10-28T18:30:00.000Z',
      temperature: 20,
      humidity: 50,
      windSpeed: -5,
      windDirection: 180,
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects current weather with a wind direction above 360', () => {
    const parsed = CurrentRegionalWeatherSchema.safeParse({
      observedAt: '2026-10-28T18:30:00.000Z',
      temperature: 20,
      humidity: 50,
      windSpeed: 5,
      windDirection: 450,
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects current weather with an invalid observation timestamp', () => {
    const invalidWeather = {
      observedAt: 'yesterday',
      temperature: 20,
      humidity: 50,
      windSpeed: 5,
      windDirection: 180,
    };

    const parsed = CurrentRegionalWeatherSchema.safeParse(invalidWeather);
    expect(parsed.success).toBe(false);
  });
});
