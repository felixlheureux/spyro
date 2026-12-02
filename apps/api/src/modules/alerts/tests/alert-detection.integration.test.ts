import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { addSeconds, subSeconds } from 'date-fns';
import type { TelemetryReadingItem } from '@spyro/contracts';
import { createTestApp } from '../../../../test/support/test-app.js';
import { db, seedTestSensor, telemetry } from '../../../../test/support/test-db.js';
import { alerts } from '../schema.js';

const T0 = new Date('2026-11-14T15:05:00Z');

function reading(
  sensorId: string,
  values: Partial<TelemetryReadingItem> = {},
  observedAt = T0,
): TelemetryReadingItem {
  return {
    sensorId,
    observedAt: observedAt.toISOString(),
    temperature: 20,
    humidity: 60,
    windSpeed: 5,
    windDirection: 180,
    smoke: 0,
    battery: 90,
    ...values,
  };
}

describe('Alert detection on telemetry ingestion', () => {
  const app = createTestApp();

  async function postBatch(items: TelemetryReadingItem[]) {
    const response = await request(app).post('/api/telemetry/batch').send({ items });
    expect(response.status).toBe(201);
  }

  const storedAlerts = () => db.select().from(alerts);

  it('creates no alert for a normal batch', async () => {
    const sensor = await seedTestSensor();

    await postBatch([reading(sensor.id)]);

    expect(await storedAlerts()).toEqual([]);
  });

  it('creates an active alert for an anomalous reading', async () => {
    const sensor = await seedTestSensor();

    await postBatch([reading(sensor.id, { smoke: 40 })]);

    expect(await storedAlerts()).toEqual([
      expect.objectContaining({
        sensorId: sensor.id,
        type: 'smoke_high',
        severity: 'info',
        status: 'active',
        measuredValue: 40,
        referenceValue: null,
        firstDetectedAt: T0,
        lastDetectedAt: T0,
      }),
    ]);
  });

  it('keeps a single alert while the anomaly continues', async () => {
    const sensor = await seedTestSensor();

    await postBatch([reading(sensor.id, { smoke: 40 })]);
    await postBatch([reading(sensor.id, { smoke: 40 }, addSeconds(T0, 1))]);

    const stored = await storedAlerts();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ firstDetectedAt: T0, lastDetectedAt: addSeconds(T0, 1) });
  });

  it('keeps the most severe anomaly when a batch holds several readings of a sensor', async () => {
    const sensor = await seedTestSensor();

    await postBatch([
      reading(sensor.id, { smoke: 40 }),
      reading(sensor.id, { smoke: 60 }, addSeconds(T0, 1)),
    ]);

    const stored = await storedAlerts();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ severity: 'warning', measuredValue: 60 });
  });

  it('escalates a seen alert and makes it active again', async () => {
    const sensor = await seedTestSensor();
    await postBatch([reading(sensor.id, { smoke: 40 })]);
    const [created] = await storedAlerts();
    await request(app).post(`/api/alerts/${created.id}/acknowledge`);

    await postBatch([reading(sensor.id, { smoke: 60 }, addSeconds(T0, 1))]);

    const [escalated] = await storedAlerts();
    expect(escalated).toMatchObject({
      id: created.id,
      severity: 'warning',
      status: 'active',
      measuredValue: 60,
      acknowledgedAt: null,
      firstDetectedAt: T0,
      lastDetectedAt: addSeconds(T0, 1),
    });
  });

  it('never lowers the severity of an alert', async () => {
    const sensor = await seedTestSensor();
    await postBatch([reading(sensor.id, { smoke: 60 })]);

    await postBatch([reading(sensor.id, { smoke: 40 }, addSeconds(T0, 1))]);

    const [stored] = await storedAlerts();
    expect(stored).toMatchObject({
      severity: 'warning',
      measuredValue: 60,
      lastDetectedAt: addSeconds(T0, 1),
    });
  });

  it('does not move the last detection time back for a late batch', async () => {
    const sensor = await seedTestSensor();
    await postBatch([reading(sensor.id, { smoke: 40 })]);

    await postBatch([reading(sensor.id, { smoke: 40 }, subSeconds(T0, 10))]);

    const [stored] = await storedAlerts();
    expect(stored.lastDetectedAt).toEqual(T0);
  });

  it('creates a new alert once the previous one is resolved', async () => {
    const sensor = await seedTestSensor();
    await postBatch([reading(sensor.id, { smoke: 40 })]);
    const [first] = await storedAlerts();
    await request(app).post(`/api/alerts/${first.id}/resolve`);

    await postBatch([reading(sensor.id, { smoke: 40 }, addSeconds(T0, 1))]);

    const stored = await storedAlerts();
    expect(stored).toHaveLength(2);
    expect(stored.map((alert) => alert.status).sort()).toEqual(['active', 'resolved']);
  });

  it('ignores disabled sensors', async () => {
    const sensor = await seedTestSensor({
      code: 'SENSOR-DISABLED',
      location: [-74.5, 46.2],
      disabledAt: new Date(),
    });

    await postBatch([reading(sensor.id, { smoke: 200, temperature: 60 })]);

    expect(await storedAlerts()).toEqual([]);
  });

  it('compares readings to the sensor average of the previous 5 minutes', async () => {
    const sensor = await seedTestSensor();
    await db.insert(telemetry).values(
      Array.from({ length: 60 }, (_, index) => ({
        sensorId: sensor.id,
        observedAt: subSeconds(T0, index + 1),
        temperature: 20,
        humidity: 60,
        windSpeed: 5,
        windDirection: 180,
        smoke: 0,
        battery: 90,
      })),
    );

    await postBatch([reading(sensor.id, { temperature: 30, humidity: 45 })]);

    // Heat and dryness together corroborate a critical rise.
    const stored = await storedAlerts();
    expect(stored).toHaveLength(2);
    expect(stored).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'temperature_rise',
          severity: 'critical',
          measuredValue: 30,
          referenceValue: 20,
        }),
        expect.objectContaining({
          type: 'humidity_drop',
          severity: 'warning',
          measuredValue: 45,
          referenceValue: 60,
        }),
      ]),
    );
  });
});
