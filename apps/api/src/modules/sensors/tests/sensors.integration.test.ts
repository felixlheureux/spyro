import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import {
  SensorSchema,
  TelemetryReadingSchema,
  TelemetryHistoryResponseSchema,
} from '@spyro/contracts';
import { createTestApp } from '../../../../test/support/test-app.js';
import { db, seedTestSensor, telemetry } from '../../../../test/support/test-db.js';

describe('Sensors & Telemetry Module Integration Flow', () => {
  const app = createTestApp();
  afterEach(() => {
    vi.useRealTimers();
  });

  it('GET /api/sensors returns an empty fleet when no sensors exist', async () => {
    const response = await request(app).get('/api/sensors');

    expect(response.status).toBe(200);
    expect(response.body).toEqual([]);
  });

  it('GET /api/sensors returns distinct sensors with GeoJSON points', async () => {
    const first = await seedTestSensor();
    const second = await seedTestSensor({
      code: 'SENSOR-002',
      location: [-74.502, 46.202],
      disabledAt: null,
    });

    const response = await request(app).get('/api/sensors');

    expect(response.status).toBe(200);
    const fleet = SensorSchema.array().parse(response.body);
    expect(fleet).toHaveLength(2);
    expect(fleet).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: first.id,
          code: first.code,
          location: { type: 'Point', coordinates: [-74.5, 46.2] },
        }),
        expect.objectContaining({
          id: second.id,
          code: second.code,
          location: { type: 'Point', coordinates: [-74.502, 46.202] },
        }),
      ]),
    );
    expect(first.id).not.toBe(second.id);
  });

  it('GET /api/sensors/:id returns sensor details for a valid ID', async () => {
    const sensor = await seedTestSensor();
    const response = await request(app).get(`/api/sensors/${sensor.id}`);

    expect(response.status).toBe(200);
    expect(SensorSchema.parse(response.body)).toMatchObject({
      id: sensor.id,
      code: sensor.code,
      disabledAt: null,
    });
  });

  it('GET /api/sensors/:id returns 404 with SENSOR_NOT_FOUND for an unknown ID', async () => {
    const response = await request(app).get('/api/sensors/550e8400-e29b-41d4-a716-446655440000');

    expect(response.status).toBe(404);
    expect(response.body.error).toMatchObject({
      code: 'SENSOR_NOT_FOUND',
      message: expect.any(String),
      requestId: response.headers['x-request-id'],
    });
  });

  it('POST /api/sensors/:id/deactivate stores a timestamp and returns it', async () => {
    const sensor = await seedTestSensor();

    const response = await request(app).post(`/api/sensors/${sensor.id}/deactivate`);

    expect(response.status).toBe(200);
    expect(SensorSchema.parse(response.body)).toMatchObject({
      id: sensor.id,
      code: sensor.code,
      disabledAt: expect.any(String),
    });
    expect(new Date(response.body.disabledAt).toISOString()).toBe(response.body.disabledAt);

    const fleet = await request(app).get('/api/sensors');
    expect(fleet.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: sensor.id, disabledAt: response.body.disabledAt }),
      ]),
    );
  });

  it('POST /api/sensors/:id/deactivate returns 404 for an unknown sensor', async () => {
    const response = await request(app).post(
      '/api/sensors/550e8400-e29b-41d4-a716-446655440000/deactivate',
    );

    expect(response.status).toBe(404);
    expect(response.body.error).toMatchObject({
      code: 'SENSOR_NOT_FOUND',
      message: expect.any(String),
      requestId: response.headers['x-request-id'],
    });
  });

  it('POST /api/sensors/:id/activate updates an inactive sensor and returns it', async () => {
    const sensor = await seedTestSensor({
      code: 'SENSOR-001',
      location: [-74.5, 46.2],
      disabledAt: new Date('2026-06-01T00:00:00.000Z'),
    });

    const response = await request(app).post(`/api/sensors/${sensor.id}/activate`);

    expect(response.status).toBe(200);
    expect(SensorSchema.parse(response.body)).toMatchObject({
      id: sensor.id,
      code: sensor.code,
      disabledAt: null,
    });

    const fleet = await request(app).get('/api/sensors');
    expect(fleet.body).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: sensor.id, disabledAt: null })]),
    );

    const telemetryResponse = await request(app)
      .post('/api/telemetry/batch')
      .send({
        items: [
          {
            sensorId: sensor.id,
            observedAt: '2026-07-01T12:00:00.000Z',
            temperature: 20,
            humidity: 50,
            windSpeed: 5,
            windDirection: 90,
            smoke: 0.01,
            battery: 95,
          },
        ],
      });

    expect(telemetryResponse.status).toBe(201);
    expect(telemetryResponse.body.processedCount).toBe(1);
  });

  it('POST /api/sensors/:id/activate returns 404 for an unknown sensor', async () => {
    const response = await request(app).post(
      '/api/sensors/550e8400-e29b-41d4-a716-446655440000/activate',
    );

    expect(response.status).toBe(404);
    expect(response.body.error).toMatchObject({
      code: 'SENSOR_NOT_FOUND',
      message: expect.any(String),
      requestId: response.headers['x-request-id'],
    });
  });

  it('POST /api/telemetry/batch persists readings for multiple sensors and retrieves each latest observation', async () => {
    const first = await seedTestSensor();
    const second = await seedTestSensor({
      code: 'SENSOR-002',
      location: [-74.502, 46.202],
      disabledAt: null,
    });
    const latestFirstReading = {
      sensorId: first.id,
      observedAt: '2026-07-01T12:01:00.000Z',
      temperature: 28.5,
      humidity: 35,
      windSpeed: 22,
      windDirection: 180,
      smoke: 0.12,
      battery: 88,
    };
    const secondReading = {
      ...latestFirstReading,
      sensorId: second.id,
      temperature: 24,
      smoke: 0.01,
    };
    const earlierFirstReading = {
      ...latestFirstReading,
      observedAt: '2026-07-01T12:00:00.000Z',
      temperature: 27,
    };
    // Arrival order must not determine the latest observation.
    const items = [latestFirstReading, secondReading, earlierFirstReading];

    const response = await request(app).post('/api/telemetry/batch').send({ items });

    expect(response.status).toBe(201);
    expect(response.body.processedCount).toBe(3);
    const persisted = await db.select().from(telemetry);
    expect(persisted).toHaveLength(3);
    expect(persisted).toEqual(
      expect.arrayContaining(
        items.map((item) =>
          expect.objectContaining({ ...item, observedAt: new Date(item.observedAt) }),
        ),
      ),
    );

    for (const expected of [latestFirstReading, secondReading]) {
      const latest = await request(app).get(`/api/sensors/${expected.sensorId}/telemetry/latest`);
      expect(latest.status).toBe(200);
      expect(TelemetryReadingSchema.parse(latest.body)).toMatchObject(expected);
      expect(Object.keys(latest.body).sort()).toEqual(
        [...Object.keys(expected), 'id', 'createdAt'].sort(),
      );
    }
  });

  it('GET /api/sensors/:id/telemetry/latest returns 404 when a sensor has no readings', async () => {
    const sensor = await seedTestSensor();
    const response = await request(app).get(`/api/sensors/${sensor.id}/telemetry/latest`);

    expect(response.status).toBe(404);
    expect(response.body.error).toMatchObject({
      code: 'TELEMETRY_NOT_FOUND',
      message: expect.any(String),
      requestId: response.headers['x-request-id'],
    });
  });

  it('POST /api/telemetry/batch persists readings for active and inactive sensors', async () => {
    const activeSensor = await seedTestSensor();
    const inactiveSensor = await seedTestSensor({
      code: 'SENSOR-INACTIVE',
      location: [-74.502, 46.202],
      disabledAt: new Date('2026-06-01T00:00:00.000Z'),
    });
    const reading = {
      observedAt: '2026-07-01T12:00:00.000Z',
      temperature: 28.5,
      humidity: 35,
      windSpeed: 22,
      windDirection: 180,
      smoke: 0.12,
      battery: 88,
    };

    const response = await request(app)
      .post('/api/telemetry/batch')
      .send({
        items: [
          { ...reading, sensorId: activeSensor.id },
          { ...reading, sensorId: inactiveSensor.id },
        ],
      });

    expect(response.status).toBe(201);
    expect(response.body.processedCount).toBe(2);
    expect(await db.select().from(telemetry)).toHaveLength(2);

    const latest = await request(app).get(`/api/sensors/${inactiveSensor.id}/telemetry/latest`);
    expect(latest.status).toBe(200);
    expect(TelemetryReadingSchema.parse(latest.body)).toMatchObject({
      ...reading,
      sensorId: inactiveSensor.id,
    });
  });

  it('persists explicit null measures and keeps last readings accessible after deactivation', async () => {
    const sensor = await seedTestSensor();
    const item = {
      sensorId: sensor.id,
      observedAt: '2026-10-30T12:00:00Z',
      temperature: null,
      humidity: 45,
      windSpeed: 0,
      windDirection: null,
      smoke: null,
      battery: 80,
    };
    await request(app)
      .post('/api/telemetry/batch')
      .send({ items: [item] })
      .expect(201);
    expect(await db.select().from(telemetry)).toEqual([
      expect.objectContaining({ ...item, observedAt: new Date(item.observedAt) }),
    ]);
    await request(app).post(`/api/sensors/${sensor.id}/deactivate`).expect(200);
    const latest = await request(app).get(`/api/sensors/${sensor.id}/telemetry/latest`).expect(200);
    expect(TelemetryReadingSchema.parse(latest.body)).toMatchObject({
      ...item,
      observedAt: '2026-10-30T12:00:00.000Z',
    });
  });

  it('requires explicit null rather than omitted environmental fields', async () => {
    const sensor = await seedTestSensor();
    const response = await request(app)
      .post('/api/telemetry/batch')
      .send({
        items: [
          {
            sensorId: sensor.id,
            observedAt: '2026-10-30T12:00:00Z',
            humidity: 45,
            windSpeed: 0,
            windDirection: null,
            smoke: null,
            battery: 80,
          },
        ],
      });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(await db.select().from(telemetry)).toEqual([]);
  });

  it('POST /api/telemetry/batch rejects malformed payloads without persisting readings', async () => {
    const response = await request(app)
      .post('/api/telemetry/batch')
      .send({
        items: [{ sensorId: 'not-a-uuid', observedAt: 'invalid-date', temperature: 'hot' }],
      });

    expect(response.status).toBe(400);
    expect(response.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: expect.any(String),
      requestId: response.headers['x-request-id'],
    });
    expect(await db.select().from(telemetry)).toEqual([]);
  });

  it('GET /api/sensors/:id/telemetry/history returns an empty history when a sensor has no readings', async () => {
    const sensor = await seedTestSensor();

    const response = await request(app)
      .get(`/api/sensors/${sensor.id}/telemetry/history`)
      .query({ hours: 1, maxPoints: 1000 });

    expect(response.status).toBe(200);

    const history = TelemetryHistoryResponseSchema.parse(response.body);

    expect(history).toMatchObject({
      items: [],
      totalReadings: 0,
      downsampled: false,
    });
  });

  it('GET /api/sensors/:id/telemetry/history returns sensor readings within the requested period in chronological order', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-07-01T13:00:00.000Z'));

    const sensor = await seedTestSensor();

    const otherSensor = await seedTestSensor({
      code: 'SENSOR-002',
      location: [-74.502, 46.202],
      disabledAt: null,
    });

    const baseReading = {
      sensorId: sensor.id,
      temperature: 25,
      humidity: 45,
      windSpeed: 10,
      windDirection: 180,
      smoke: 0.01,
      battery: 90,
    };

    await db.insert(telemetry).values([
      {
        ...baseReading,
        observedAt: new Date('2026-07-01T12:45:00.000Z'),
      },
      {
        ...baseReading,
        observedAt: new Date('2026-07-01T11:59:00.000Z'),
      },
      {
        ...baseReading,
        observedAt: new Date('2026-07-01T12:15:00.000Z'),
      },
      {
        ...baseReading,
        observedAt: new Date('2026-07-01T13:01:00.000Z'),
      },
      {
        ...baseReading,
        sensorId: otherSensor.id,
        observedAt: new Date('2026-07-01T12:30:00.000Z'),
      },
    ]);
    const response = await request(app)
      .get(`/api/sensors/${sensor.id}/telemetry/history`)
      .query({ hours: 1, maxPoints: 1000 });

    expect(response.status).toBe(200);

    const history = TelemetryHistoryResponseSchema.parse(response.body);

    expect(history).toMatchObject({
      from: '2026-07-01T12:00:00.000Z',
      to: '2026-07-01T13:00:00.000Z',
      totalReadings: 2,
      downsampled: false,
    });

    expect(history.items.map((reading) => reading.observedAt)).toEqual([
      '2026-07-01T12:15:00.000Z',
      '2026-07-01T12:45:00.000Z',
    ]);

    expect(history.items.every((reading) => reading.sensorId === sensor.id)).toBe(true);
  });

  it('GET /api/sensors/:id/telemetry/history averages readings into fixed time buckets', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-07-01T13:00:00.000Z'));

    const sensor = await seedTestSensor();

    const readings = [
      { observedAt: '2026-07-01T12:00:00.000Z', temperature: 20, windDirection: 350 },
      { observedAt: '2026-07-01T12:10:00.000Z', temperature: 22, windDirection: 10 },
      { observedAt: '2026-07-01T12:20:00.000Z', temperature: 24, windDirection: 90 },
      { observedAt: '2026-07-01T12:30:00.000Z', temperature: null, windDirection: 90 },
      { observedAt: '2026-07-01T12:40:00.000Z', temperature: 30, windDirection: 180 },
      { observedAt: '2026-07-01T12:50:00.000Z', temperature: 32, windDirection: 180 },
    ];

    await db.insert(telemetry).values(
      readings.map((reading) => ({
        sensorId: sensor.id,
        observedAt: new Date(reading.observedAt),
        temperature: reading.temperature,
        humidity: 45,
        windSpeed: 10,
        windDirection: reading.windDirection,
        smoke: 0.01,
        battery: 90,
      })),
    );

    // 1 h over 3 points gives 20-minute buckets.
    const response = await request(app)
      .get(`/api/sensors/${sensor.id}/telemetry/history`)
      .query({ hours: 1, maxPoints: 3 });

    expect(response.status).toBe(200);

    const history = TelemetryHistoryResponseSchema.parse(response.body);

    expect(history).toMatchObject({
      totalReadings: 6,
      downsampled: true,
    });

    expect(history.items.map((item) => item.observedAt)).toEqual([
      '2026-07-01T12:00:00.000Z',
      '2026-07-01T12:20:00.000Z',
      '2026-07-01T12:40:00.000Z',
    ]);
    expect(history.items.map((item) => item.temperature)).toEqual([21, 24, 31]);
    expect(history.items[0].windDirection).toBeCloseTo(0, 6);
    expect(history.items[1].windDirection).toBeCloseTo(90, 6);
    expect(history.items[2].windDirection).toBeCloseTo(180, 6);
  });

  it('GET /api/sensors/:id/telemetry/history keeps past buckets stable as the period moves', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });

    const sensor = await seedTestSensor();

    await db.insert(telemetry).values(
      Array.from({ length: 120 }, (_, index) => ({
        sensorId: sensor.id,
        observedAt: new Date(Date.parse('2026-07-01T12:00:00.000Z') + index * 30_000),
        temperature: index,
        humidity: 45,
        windSpeed: 10,
        windDirection: 180,
        smoke: 0.01,
        battery: 90,
      })),
    );

    const fetchHistory = async (now: string) => {
      vi.setSystemTime(new Date(now));
      const response = await request(app)
        .get(`/api/sensors/${sensor.id}/telemetry/history`)
        .query({ hours: 1, maxPoints: 10 });

      return TelemetryHistoryResponseSchema.parse(response.body);
    };

    // 6-minute buckets: only the oldest bucket loses readings as the period moves.
    const first = await fetchHistory('2026-07-01T13:00:00.000Z');
    const later = await fetchHistory('2026-07-01T13:01:30.000Z');

    expect(first.items).toHaveLength(10);
    expect(later.items).toHaveLength(10);
    expect(later.items[0]).not.toEqual(first.items[0]);
    expect(later.items.slice(1)).toEqual(first.items.slice(1));
  });

  it('GET /api/sensors/:id/telemetry/history averages the whole period when maxPoints is 1', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-07-01T13:00:00.000Z'));

    const sensor = await seedTestSensor();

    const dates = [
      '2026-07-01T12:00:00.000Z',
      '2026-07-01T12:10:00.000Z',
      '2026-07-01T12:20:00.000Z',
      '2026-07-01T12:30:00.000Z',
      '2026-07-01T12:40:00.000Z',
      '2026-07-01T12:50:00.000Z',
    ];

    await db.insert(telemetry).values(
      dates.map((date, index) => ({
        sensorId: sensor.id,
        observedAt: new Date(date),
        temperature: 20 + index,
        humidity: 45,
        windSpeed: 10,
        windDirection: 180,
        smoke: 0.01,
        battery: 90,
      })),
    );

    const response = await request(app)
      .get(`/api/sensors/${sensor.id}/telemetry/history`)
      .query({ hours: 1, maxPoints: 1 });

    expect(response.status).toBe(200);

    const history = TelemetryHistoryResponseSchema.parse(response.body);

    expect(history).toMatchObject({
      totalReadings: 6,
      downsampled: true,
    });

    expect(history.items).toHaveLength(1);
    expect(history.items[0]).toMatchObject({
      observedAt: '2026-07-01T12:00:00.000Z',
      temperature: 22.5,
    });
  });

  it('GET /api/sensors/:id/telemetry/history returns 404 with SENSOR_NOT_FOUND for an unknown ID', async () => {
    const response = await request(app).get(
      '/api/sensors/550e8400-e29b-41d4-a716-446655440000/telemetry/history',
    );

    expect(response.status).toBe(404);
    expect(response.body.error).toMatchObject({
      code: 'SENSOR_NOT_FOUND',
      message: expect.any(String),
      requestId: response.headers['x-request-id'],
    });
  });

  it('GET /api/sensors/:id/telemetry/history returns 400 with VALIDATION_ERROR for an invalid ID', async () => {
    const response = await request(app).get('/api/sensors/not-a-uuid/telemetry/history');

    expect(response.status).toBe(400);
    expect(response.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: expect.any(String),
      requestId: response.headers['x-request-id'],
    });
  });

  it('GET /api/sensors/:id/telemetry/history returns 400 with VALIDATION_ERROR for hours above 24', async () => {
    const sensor = await seedTestSensor();

    const response = await request(app)
      .get(`/api/sensors/${sensor.id}/telemetry/history`)
      .query({ hours: 25, maxPoints: 1000 });

    expect(response.status).toBe(400);
    expect(response.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: expect.any(String),
      requestId: response.headers['x-request-id'],
    });
  });

  it('GET /api/sensors/:id/telemetry/history returns 400 with VALIDATION_ERROR for maxPoints above 1000', async () => {
    const sensor = await seedTestSensor();

    const response = await request(app)
      .get(`/api/sensors/${sensor.id}/telemetry/history`)
      .query({ hours: 1, maxPoints: 1001 });

    expect(response.status).toBe(400);
    expect(response.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: expect.any(String),
      requestId: response.headers['x-request-id'],
    });
  });
});
