import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { eq, sql } from 'drizzle-orm';
import { AlertSchema } from '@spyro/contracts';
import { createTestApp } from '../../../../test/support/test-app.js';
import { db, seedTestSensor } from '../../../../test/support/test-db.js';
import { alerts } from '../schema.js';

type NewAlert = typeof alerts.$inferInsert;

async function seedAlert(data: Partial<NewAlert> & Pick<NewAlert, 'sensorId'>) {
  const [created] = await db
    .insert(alerts)
    .values({
      type: 'temperature_rise',
      severity: 'warning',
      measuredValue: 24,
      referenceValue: 18,
      firstDetectedAt: new Date('2026-11-14T15:00:00Z'),
      lastDetectedAt: new Date('2026-11-14T15:00:00Z'),
      ...data,
    })
    .returning();
  return created;
}

describe('Alerts Module Integration Flow', () => {
  const app = createTestApp();

  it('GET /api/alerts returns an empty list when no alert exists', async () => {
    const response = await request(app).get('/api/alerts');

    expect(response.status).toBe(200);
    expect(response.body).toEqual([]);
  });

  it('GET /api/alerts returns unresolved alerts, most recently detected first', async () => {
    const sensor = await seedTestSensor();
    const older = await seedAlert({
      sensorId: sensor.id,
      type: 'humidity_drop',
      status: 'acknowledged',
      acknowledgedAt: new Date('2026-11-14T15:02:00Z'),
      lastDetectedAt: new Date('2026-11-14T15:01:00Z'),
    });
    const newer = await seedAlert({
      sensorId: sensor.id,
      lastDetectedAt: new Date('2026-11-14T15:05:00Z'),
    });
    await seedAlert({
      sensorId: sensor.id,
      type: 'smoke_high',
      referenceValue: null,
      status: 'resolved',
      resolvedAt: new Date('2026-11-14T15:03:00Z'),
    });

    const response = await request(app).get('/api/alerts');

    expect(response.status).toBe(200);
    const list = AlertSchema.array().parse(response.body);
    expect(list.map((alert) => alert.id)).toEqual([newer.id, older.id]);
    expect(list[0]).toMatchObject({
      sensorId: sensor.id,
      type: 'temperature_rise',
      severity: 'warning',
      status: 'active',
      measuredValue: 24,
      referenceValue: 18,
      lastDetectedAt: '2026-11-14T15:05:00.000Z',
      acknowledgedAt: null,
      resolvedAt: null,
    });
  });

  it('POST /api/alerts/:id/acknowledge marks an active alert as seen', async () => {
    const sensor = await seedTestSensor();
    const alert = await seedAlert({ sensorId: sensor.id });

    const response = await request(app).post(`/api/alerts/${alert.id}/acknowledge`);

    expect(response.status).toBe(200);
    const body = AlertSchema.parse(response.body);
    expect(body.status).toBe('acknowledged');
    expect(body.acknowledgedAt).not.toBeNull();

    const [stored] = await db.select().from(alerts).where(eq(alerts.id, alert.id));
    expect(stored.status).toBe('acknowledged');
    expect(stored.acknowledgedAt).toBeInstanceOf(Date);
  });

  it('POST /api/alerts/:id/acknowledge keeps the first acknowledgement time', async () => {
    const sensor = await seedTestSensor();
    const acknowledgedAt = new Date('2026-11-14T15:02:00Z');
    const alert = await seedAlert({ sensorId: sensor.id, status: 'acknowledged', acknowledgedAt });

    const response = await request(app).post(`/api/alerts/${alert.id}/acknowledge`);

    expect(response.status).toBe(200);
    expect(response.body.acknowledgedAt).toBe(acknowledgedAt.toISOString());
  });

  it('POST /api/alerts/:id/acknowledge does not reopen a resolved alert', async () => {
    const sensor = await seedTestSensor();
    const alert = await seedAlert({
      sensorId: sensor.id,
      status: 'resolved',
      resolvedAt: new Date('2026-11-14T15:03:00Z'),
    });

    const response = await request(app).post(`/api/alerts/${alert.id}/acknowledge`);

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('resolved');
    expect(response.body.acknowledgedAt).toBeNull();
  });

  it('POST /api/alerts/:id/acknowledge returns 404 for an unknown alert', async () => {
    const response = await request(app).post(
      '/api/alerts/550e8400-e29b-41d4-a716-446655440000/acknowledge',
    );

    expect(response.status).toBe(404);
    expect(response.body.error).toMatchObject({
      code: 'ALERT_NOT_FOUND',
      message: expect.any(String),
      requestId: response.headers['x-request-id'],
    });
  });

  it('POST /api/alerts/:id/acknowledge returns 400 for an invalid ID', async () => {
    const response = await request(app).post('/api/alerts/not-a-uuid/acknowledge');

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('POST /api/alerts/:id/resolve resolves an active alert and removes it from the list', async () => {
    const sensor = await seedTestSensor();
    const alert = await seedAlert({ sensorId: sensor.id });

    const response = await request(app).post(`/api/alerts/${alert.id}/resolve`);

    expect(response.status).toBe(200);
    const body = AlertSchema.parse(response.body);
    expect(body.status).toBe('resolved');
    expect(body.resolvedAt).not.toBeNull();

    const [stored] = await db.select().from(alerts).where(eq(alerts.id, alert.id));
    expect(stored.status).toBe('resolved');

    const list = await request(app).get('/api/alerts');
    expect(list.body).toEqual([]);
  });

  it('POST /api/alerts/:id/resolve resolves an acknowledged alert', async () => {
    const sensor = await seedTestSensor();
    const alert = await seedAlert({
      sensorId: sensor.id,
      status: 'acknowledged',
      acknowledgedAt: new Date('2026-11-14T15:02:00Z'),
    });

    const response = await request(app).post(`/api/alerts/${alert.id}/resolve`);

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('resolved');
    expect(response.body.acknowledgedAt).toBe('2026-11-14T15:02:00.000Z');
  });

  it('POST /api/alerts/:id/resolve keeps the first resolution time', async () => {
    const sensor = await seedTestSensor();
    const resolvedAt = new Date('2026-11-14T15:03:00Z');
    const alert = await seedAlert({ sensorId: sensor.id, status: 'resolved', resolvedAt });

    const response = await request(app).post(`/api/alerts/${alert.id}/resolve`);

    expect(response.status).toBe(200);
    expect(response.body.resolvedAt).toBe(resolvedAt.toISOString());
  });

  it('POST /api/alerts/:id/resolve returns 404 for an unknown alert', async () => {
    const response = await request(app).post(
      '/api/alerts/550e8400-e29b-41d4-a716-446655440000/resolve',
    );

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('ALERT_NOT_FOUND');
  });

  it('POST /api/alerts/resolve resolves the listed alerts and ignores unknown or resolved ones', async () => {
    const sensor = await seedTestSensor();
    const active = await seedAlert({ sensorId: sensor.id });
    const seen = await seedAlert({
      sensorId: sensor.id,
      type: 'smoke_high',
      status: 'acknowledged',
      acknowledgedAt: new Date('2026-11-14T15:01:00Z'),
    });
    const resolvedAt = new Date('2026-11-14T15:02:00Z');
    const resolved = await seedAlert({
      sensorId: sensor.id,
      type: 'humidity_drop',
      status: 'resolved',
      resolvedAt,
    });
    const unlisted = await seedAlert({
      sensorId: (await seedTestSensor({ code: 'SENSOR-002', location: [-74.5, 46.2] })).id,
    });

    const response = await request(app)
      .post('/api/alerts/resolve')
      .send({
        alertIds: [active.id, seen.id, resolved.id, '33333333-3333-4333-8333-333333333333'],
      });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ updatedCount: 2 });
    const stored = new Map((await db.select().from(alerts)).map((alert) => [alert.id, alert]));
    expect(stored.get(active.id)?.status).toBe('resolved');
    expect(stored.get(seen.id)?.status).toBe('resolved');
    expect(stored.get(resolved.id)?.resolvedAt).toEqual(resolvedAt);
    // An alert the operator did not list stays open.
    expect(stored.get(unlisted.id)?.status).toBe('active');
  });

  it('POST /api/alerts/acknowledge marks only the listed active alerts as seen', async () => {
    const sensor = await seedTestSensor();
    const active = await seedAlert({ sensorId: sensor.id });
    const seenAt = new Date('2026-11-14T15:01:00Z');
    const seen = await seedAlert({
      sensorId: sensor.id,
      type: 'smoke_high',
      status: 'acknowledged',
      acknowledgedAt: seenAt,
    });
    const unlisted = await seedAlert({ sensorId: sensor.id, type: 'humidity_drop' });

    const response = await request(app)
      .post('/api/alerts/acknowledge')
      .send({ alertIds: [active.id, seen.id] });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ updatedCount: 1 });
    const stored = new Map((await db.select().from(alerts)).map((alert) => [alert.id, alert]));
    expect(stored.get(active.id)?.status).toBe('acknowledged');
    expect(stored.get(seen.id)?.acknowledgedAt).toEqual(seenAt);
    expect(stored.get(unlisted.id)?.status).toBe('active');
  });

  it('rejects an empty or invalid alert selection', async () => {
    for (const path of ['/api/alerts/acknowledge', '/api/alerts/resolve']) {
      for (const body of [{}, { alertIds: [] }, { alertIds: ['not-a-uuid'] }]) {
        const response = await request(app).post(path).send(body);

        expect(response.status).toBe(400);
        expect(response.body.error).toMatchObject({ code: 'VALIDATION_ERROR' });
      }
    }
  });

  it('allows only one unresolved alert per sensor and type', async () => {
    const sensor = await seedTestSensor();
    await seedAlert({ sensorId: sensor.id });

    await expect(seedAlert({ sensorId: sensor.id })).rejects.toThrow();
  });

  it('allows a new alert once the previous one for the same sensor and type is resolved', async () => {
    const sensor = await seedTestSensor();
    await seedAlert({ sensorId: sensor.id, status: 'resolved', resolvedAt: new Date() });

    await expect(seedAlert({ sensorId: sensor.id })).resolves.toBeDefined();
  });

  it('rejects an invalid type, severity or status in the database', async () => {
    const sensor = await seedTestSensor();
    const insert = (values: { type?: string; severity?: string; status?: string }) =>
      db.execute(sql`
        INSERT INTO alerts
          (sensor_id, type, severity, status, measured_value, first_detected_at, last_detected_at)
        VALUES (
          ${sensor.id}, ${values.type ?? 'temperature_rise'}, ${values.severity ?? 'info'},
          ${values.status ?? 'active'}, 1, now(), now()
        )
      `);

    await expect(insert({})).resolves.toBeDefined();
    await expect(insert({ type: 'wind_gust' })).rejects.toThrow();
    await expect(insert({ severity: 'extreme' })).rejects.toThrow();
    await expect(insert({ status: 'archived' })).rejects.toThrow();
  });
});
