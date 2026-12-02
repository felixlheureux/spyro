import { describe, expect, it } from 'vitest';
import { db, seedTestSensor, telemetry } from '../../../../test/support/test-db.js';
import { findRecentAverages } from '../database.js';

const since = new Date('2026-11-14T15:00:00Z');
const until = new Date('2026-11-14T15:05:00Z');

async function seedReading(
  sensorId: string,
  observedAt: string,
  values: { temperature: number | null; humidity: number | null },
) {
  await db.insert(telemetry).values({
    sensorId,
    observedAt: new Date(observedAt),
    windSpeed: 5,
    windDirection: 180,
    smoke: 0,
    battery: 90,
    ...values,
  });
}

describe('findRecentAverages', () => {
  it('returns one average per sensor for readings inside the window only', async () => {
    const first = await seedTestSensor();
    const second = await seedTestSensor({
      code: 'SENSOR-002',
      location: [-74.502, 46.202],
      disabledAt: null,
    });

    // Before the window and at its end bound: excluded.
    await seedReading(first.id, '2026-11-14T14:59:59Z', { temperature: 100, humidity: 0 });
    await seedReading(first.id, '2026-11-14T15:05:00Z', { temperature: 100, humidity: 0 });
    // Inside the window, including its start bound.
    await seedReading(first.id, '2026-11-14T15:00:00Z', { temperature: 18, humidity: 60 });
    await seedReading(first.id, '2026-11-14T15:04:59Z', { temperature: 20, humidity: 50 });
    await seedReading(second.id, '2026-11-14T15:02:00Z', { temperature: 10, humidity: 80 });

    const averages = await findRecentAverages(since, until);

    expect(averages).toHaveLength(2);
    expect(averages).toEqual(
      expect.arrayContaining([
        {
          sensorId: first.id,
          temperature: 19,
          temperatureReadings: 2,
          humidity: 55,
          humidityReadings: 2,
        },
        {
          sensorId: second.id,
          temperature: 10,
          temperatureReadings: 1,
          humidity: 80,
          humidityReadings: 1,
        },
      ]),
    );
  });

  it('ignores missing measurements in each average and its reading count', async () => {
    const sensor = await seedTestSensor();
    await seedReading(sensor.id, '2026-11-14T15:01:00Z', { temperature: 18, humidity: null });
    await seedReading(sensor.id, '2026-11-14T15:02:00Z', { temperature: null, humidity: 40 });
    await seedReading(sensor.id, '2026-11-14T15:03:00Z', { temperature: 22, humidity: null });

    const [average] = await findRecentAverages(since, until);

    expect(average).toEqual({
      sensorId: sensor.id,
      temperature: 20,
      temperatureReadings: 2,
      humidity: 40,
      humidityReadings: 1,
    });
  });

  it('returns null averages when a measurement is missing in every reading', async () => {
    const sensor = await seedTestSensor();
    await seedReading(sensor.id, '2026-11-14T15:01:00Z', { temperature: null, humidity: null });

    const [average] = await findRecentAverages(since, until);

    expect(average).toMatchObject({
      temperature: null,
      temperatureReadings: 0,
      humidity: null,
      humidityReadings: 0,
    });
  });

  it('omits sensors without readings in the window', async () => {
    const sensor = await seedTestSensor();
    await seedReading(sensor.id, '2026-11-14T14:00:00Z', { temperature: 18, humidity: 60 });

    await expect(findRecentAverages(since, until)).resolves.toEqual([]);
  });
});
