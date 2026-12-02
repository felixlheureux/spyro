import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { addHours, parseISO } from 'date-fns';
import {
  generateSensorReading,
  interpolateWeather,
  SensorBatteriesSchema,
  WeatherBaselineSchema,
  type WeatherBaseline,
} from '../src/worker.js';
import { hashString, randomFromSeed } from '../src/deterministic.js';

const sensor = { id: '550e8400-e29b-41d4-a716-446655440000', code: 'SN-TREMBLANT-001' };

function weatherFixture(): WeatherBaseline {
  return WeatherBaselineSchema.parse({
    date: '2026-09-01',
    timeZone: 'America/Toronto',
    observations: Array.from({ length: 25 }, (_, hour) => ({
      observedAt: addHours(parseISO('2026-09-01T04:00:00Z'), hour).toISOString(),
      temperature: hour,
      humidity: 50,
      windSpeed: hour,
      windDirection: hour === 0 ? 359 : 1,
      smoke: 0,
    })),
  });
}

describe('Local weather and battery validation', () => {
  it('loads both real files and validates every generated sensor reading', async () => {
    const baseline = WeatherBaselineSchema.parse(
      JSON.parse(
        await readFile(
          new URL('../../../packages/weather/data/mont-tremblant-2026-09-01.json', import.meta.url),
          'utf8',
        ),
      ),
    );
    const batteries = SensorBatteriesSchema.parse(
      JSON.parse(await readFile(new URL('../data/sensor-batteries.json', import.meta.url), 'utf8')),
    );
    expect(baseline.observations).toHaveLength(25);
    expect(batteries.sensors).toHaveLength(100);
    for (const { code, battery } of batteries.sensors) {
      const reading = generateSensorReading(
        { ...sensor, code },
        baseline,
        battery,
        '2026-10-26T15:16:00Z',
        42,
      );
      expect(reading.battery).toBe(battery);
      expect(reading.smoke).toBe(0);
      expect(Number.isFinite(reading.temperature)).toBe(true);
    }
  });

  it('rejects missing hours, invalid timestamps, shifted starts and broken values', () => {
    const baseline = weatherFixture();
    expect(
      WeatherBaselineSchema.safeParse({ ...baseline, observations: baseline.observations.slice(1) })
        .success,
    ).toBe(false);
    for (const fields of [
      { observedAt: 'bad' },
      { observedAt: '2026-09-01T05:00:00Z' },
      { temperature: '' },
      { humidity: 101 },
      { windSpeed: -1 },
      { smoke: 1 },
    ]) {
      const changed = {
        ...baseline,
        observations: baseline.observations.map((row, index) =>
          index === 0 ? { ...row, ...fields } : row,
        ),
      };
      expect(WeatherBaselineSchema.safeParse(changed).success).toBe(false);
    }
    const gap = structuredClone(baseline);
    gap.observations[10].observedAt = gap.observations[11].observedAt;
    expect(WeatherBaselineSchema.safeParse(gap).success).toBe(false);
  });

  it('rejects invalid batteries and duplicate codes', () => {
    for (const battery of [59, 101, '90', null]) {
      expect(
        SensorBatteriesSchema.safeParse({ sensors: [{ code: sensor.code, battery }] }).success,
      ).toBe(false);
    }
    expect(
      SensorBatteriesSchema.safeParse({
        sensors: [
          { code: sensor.code, battery: 90 },
          { code: sensor.code, battery: 80 },
        ],
      }).success,
    ).toBe(false);
  });
});

describe('Hourly interpolation', () => {
  it('interpolates through north with minute, second and millisecond precision', () => {
    const baseline = weatherFixture();
    const middle = interpolateWeather(baseline, parseISO('2026-10-26T04:30:00Z'));
    expect(middle.temperature).toBe(0.5);
    expect(middle.windSpeed).toBe(0.5);
    expect(middle.windDirection).toBe(0);
    expect(
      interpolateWeather(baseline, parseISO('2026-10-26T04:00:01.500Z')).temperature,
    ).toBeCloseTo(1.5 / 3600);
    expect(interpolateWeather(baseline, parseISO('2026-10-26T05:00:00Z')).temperature).toBe(1);
  });

  it('uses the final endpoint before midnight and restarts at local midnight', () => {
    const baseline = weatherFixture();
    expect(interpolateWeather(baseline, parseISO('2026-10-26T03:30:00Z')).temperature).toBe(23.5);
    expect(interpolateWeather(baseline, parseISO('2026-10-26T04:00:00Z')).temperature).toBe(0);
    expect(interpolateWeather(baseline, parseISO('2026-12-01T05:00:00Z')).temperature).toBe(0);
  });

  it('reuses the repeated Quebec hour in autumn and skips the spring gap', () => {
    const baseline = weatherFixture();
    expect(interpolateWeather(baseline, parseISO('2026-11-01T05:30:00Z'))).toEqual(
      interpolateWeather(baseline, parseISO('2026-11-01T06:30:00Z')),
    );
    expect(interpolateWeather(baseline, parseISO('2026-03-08T06:30:00Z')).temperature).toBe(1.5);
    expect(interpolateWeather(baseline, parseISO('2026-03-08T07:30:00Z')).temperature).toBe(3.5);
  });
});

describe('Per-sensor deterministic variation', () => {
  it('reproduces the replay prototype generator', () => {
    expect(hashString('hello')).toBe(1335831723);
    const random = randomFromSeed(42);
    expect(random()).toBeCloseTo(0.6011037519201636, 14);
    expect(random()).toBeCloseTo(0.44829055899754167, 14);
  });

  it('is independent of generation order and database UUID changes', () => {
    const baseline = weatherFixture();
    const at = '2026-10-26T12:16:00Z';
    const first = generateSensorReading(sensor, baseline, 77, at, 42);
    const other = { ...sensor, code: 'SN-TREMBLANT-002' };
    expect(generateSensorReading(other, baseline, 77, at, 42).temperature).not.toBe(
      first.temperature,
    );
    expect(generateSensorReading(sensor, baseline, 77, at, 42)).toEqual(first);
    expect(
      generateSensorReading({ ...sensor, id: 'different-uuid' }, baseline, 77, at, 42),
    ).toEqual({ ...first, sensorId: 'different-uuid' });
    expect(generateSensorReading(sensor, baseline, 77, at, 43).temperature).not.toBe(
      first.temperature,
    );
  });

  it('keeps noise stable within a second and changes it next second', () => {
    const baseline = weatherFixture();
    baseline.observations.forEach((row) => {
      row.temperature = 20;
    });
    const first = generateSensorReading(sensor, baseline, 60, '2026-10-26T12:16:00.001Z', 42);
    const same = generateSensorReading(sensor, baseline, 60, '2026-10-26T12:16:00.999Z', 42);
    const next = generateSensorReading(sensor, baseline, 60, '2026-10-26T12:16:01Z', 42);
    expect(same.temperature).toBe(first.temperature);
    expect(next.temperature).not.toBe(first.temperature);
    expect(Math.abs(next.temperature - first.temperature)).toBeLessThanOrEqual(0.201);
    expect(Math.abs(first.temperature - 20)).toBeLessThanOrEqual(0.6);
  });

  it('bounds humidity, wind speed and compass direction', () => {
    const baseline = weatherFixture();
    for (const humidity of [0, 100]) {
      baseline.observations.forEach((row) => {
        row.humidity = humidity;
        row.windSpeed = 0;
        row.windDirection = 0;
      });
      for (let seed = 0; seed < 50; seed++) {
        const reading = generateSensorReading(sensor, baseline, 100, '2026-10-26T12:00:00Z', seed);
        expect(reading.humidity).toBeGreaterThanOrEqual(0);
        expect(reading.humidity).toBeLessThanOrEqual(100);
        expect(reading.windSpeed).toBeGreaterThanOrEqual(0);
        expect(reading.windDirection).toBeGreaterThanOrEqual(0);
        expect(reading.windDirection).toBeLessThan(360);
      }
    }
  });
});
