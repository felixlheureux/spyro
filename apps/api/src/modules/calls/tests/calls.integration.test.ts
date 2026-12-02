import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { CallRecordSchema, CallStartResponseSchema } from '@spyro/contracts';
import { createTestApp } from '../../../../test/support/test-app.js';
import { db } from '../../../../test/support/test-db.js';
import { calls } from '../schema.js';

const TWILIO_ENV = [
  'TWILIO_ACCOUNT_SID',
  'TWILIO_API_KEY_SID',
  'TWILIO_API_KEY_SECRET',
  'TWILIO_TWIML_APP_SID',
] as const;

// Empty values override a developer's .env, so these tests never depend on real credentials.
function withoutTelephony() {
  for (const name of TWILIO_ENV) vi.stubEnv(name, '');
}

function withTelephony() {
  vi.stubEnv('TWILIO_ACCOUNT_SID', 'AC00000000000000000000000000000000');
  vi.stubEnv('TWILIO_API_KEY_SID', 'SK00000000000000000000000000000000');
  vi.stubEnv('TWILIO_API_KEY_SECRET', 'test-secret');
  vi.stubEnv('TWILIO_TWIML_APP_SID', 'AP00000000000000000000000000000000');
}

beforeEach(withoutTelephony);
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('POST /api/calls', () => {
  it('records a failed attempt and answers TELEPHONY_NOT_CONFIGURED without credentials', async () => {
    const response = await request(createTestApp())
      .post('/api/calls')
      .set('x-request-id', 'call-unconfigured')
      .send({ number: '+15145550123' });

    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      error: {
        code: 'TELEPHONY_NOT_CONFIGURED',
        message: 'Phone (VoIP) service not connected.',
        requestId: 'call-unconfigured',
      },
    });
    const rows = await db.select().from(calls);
    expect(rows).toEqual([expect.objectContaining({ number: '+15145550123', status: 'failed' })]);
  });

  it('records the call and returns a voice token when telephony is configured', async () => {
    withTelephony();

    const response = await request(createTestApp())
      .post('/api/calls')
      .send({ number: '+15145550123' });

    expect(response.status).toBe(201);
    const body = CallStartResponseSchema.parse(response.body);
    expect(body.call).toMatchObject({ number: '+15145550123', status: 'started' });
    expect(body.token.split('.')).toHaveLength(3);

    const rows = await db.select().from(calls);
    expect(rows).toEqual([
      expect.objectContaining({ id: body.call.id, number: '+15145550123', status: 'started' }),
    ]);
    expect(rows[0].calledAt.toISOString()).toBe(body.call.calledAt);
  });

  it.each([
    { body: {} },
    { body: { number: '5145550123' } },
    { body: { number: '+0145550123' } },
    { body: { number: '+1 514 555 0123' } },
    { body: { number: '+1234567890123456' } },
    { body: { number: '+12' } },
    { body: { number: '+1514555012' } },
  ])('rejects $body without recording anything', async ({ body }) => {
    withTelephony();

    const response = await request(createTestApp()).post('/api/calls').send(body);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(await db.select().from(calls)).toEqual([]);
  });
});

describe('GET /api/calls', () => {
  it('returns an empty history', async () => {
    const response = await request(createTestApp()).get('/api/calls');

    expect(response.status).toBe(200);
    expect(response.body).toEqual([]);
  });

  it('returns the 20 most recent calls first', async () => {
    await db.insert(calls).values(
      Array.from({ length: 22 }, (_, index) => ({
        number: `+1514555${String(index).padStart(4, '0')}`,
        status: index % 2 === 0 ? ('started' as const) : ('failed' as const),
        calledAt: new Date(Date.UTC(2026, 10, 26, 15, index)),
      })),
    );

    const response = await request(createTestApp()).get('/api/calls');

    expect(response.status).toBe(200);
    const history = CallRecordSchema.array().parse(response.body);
    expect(history).toHaveLength(20);
    expect(history[0]).toMatchObject({
      number: '+15145550021',
      status: 'failed',
      calledAt: '2026-11-26T15:21:00.000Z',
    });
    expect(history.at(-1)?.number).toBe('+15145550002');
  });
});
