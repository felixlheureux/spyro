import { addHours, parseISO } from 'date-fns';
import { describe, expect, it } from 'vitest';
import { exposeToFire } from '../src/fire-effect.js';
import { generateSensorReading, WeatherBaselineSchema } from '../src/worker.js';

const calm = { temperature: 20, humidity: 50, windSpeed: 2, windDirection: 90, smoke: 0 };
const at = (distanceMetres: number, weightedBurningCells = 0) => ({
  distanceMetres,
  weightedBurningCells,
});

describe('Fire exposure', () => {
  it('heats the air sharply near the fire and halves the rise every 5 m', () => {
    expect(exposeToFire(calm, at(0)).temperature).toBeCloseTo(520);
    expect(exposeToFire(calm, at(5)).temperature).toBeCloseTo(270);
    expect(exposeToFire(calm, at(50)).temperature).toBeCloseTo(20.49, 2);
  });

  it('adds smoke for every burning cell the sensor sees, so it grows with the fire', () => {
    // One cell 225 m away (weight 0.5³) versus a large front at the same distance.
    expect(exposeToFire(calm, at(225, 0.125)).smoke).toBeCloseTo(62.5);
    expect(exposeToFire(calm, at(225, 2.5)).smoke).toBeCloseTo(1250);
    expect(exposeToFire(calm, at(300, 2.5)).temperature).toBeCloseTo(20);
  });

  it('derives the humidity drop from heating at constant water content', () => {
    // +10 °C from 20 °C at 50 %: saturation pressure goes 23.4 → 42.4 hPa.
    const heated = exposeToFire(calm, at(5 * Math.log2(50)));
    expect(heated.temperature).toBeCloseTo(30);
    expect(heated.humidity).toBeCloseTo(27.5, 1);
    expect(exposeToFire(calm, at(0)).humidity).toBeLessThan(0.1);
  });

  it('leaves wind unchanged', () => {
    expect(exposeToFire(calm, at(0, 1))).toMatchObject({ windSpeed: 2, windDirection: 90 });
  });
});

describe('Sensor readings near a fire', () => {
  const sensor = { id: '550e8400-e29b-41d4-a716-446655440000', code: 'SN-TREMBLANT-001' };
  const baseline = WeatherBaselineSchema.parse({
    date: '2026-09-01',
    timeZone: 'America/Toronto',
    observations: Array.from({ length: 25 }, (_, hour) => ({
      observedAt: addHours(parseISO('2026-09-01T04:00:00Z'), hour).toISOString(),
      ...calm,
    })),
  });
  const read = (exposure?: ReturnType<typeof at>) =>
    generateSensorReading(sensor, baseline, 90, '2026-10-26T15:16:00Z', 42, exposure);

  it('saturates at the sensor measurement range inside a burning cell', () => {
    const inside = read(at(0, 5));
    expect(inside).toMatchObject({ temperature: 125, smoke: 1000 });
    // Only the sensor's own bias and noise remain.
    expect(inside.humidity).toBeLessThan(3);
  });

  it('reports smoke at a distance with near-normal temperature', () => {
    const far = read(at(400, 0.2));
    expect(far.smoke).toBeCloseTo(100);
    expect(far.temperature).toBeCloseTo(read().temperature!, 1);
  });

  it('reports weather only without a burning cell', () => {
    expect(read()).toMatchObject({ smoke: 0 });
    expect(read().temperature).toBeLessThan(21);
  });
});
