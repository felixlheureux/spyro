import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { sql } from 'drizzle-orm';
import { FireStateResponseSchema } from '@spyro/contracts';
import { createTestApp } from '../../../../test/support/test-app.js';
import { createFireGridConfig } from '../../../../test/support/fire-grid.js';
import { db } from '../../../../test/support/test-db.js';
import { generateFireGrid } from '../database.js';
import { cellCombustions } from '../schema.js';

const app = createTestApp();

describe('Fire state API integration flow', () => {
  it('returns a full empty snapshot and a database asOf for a valid simulation ID', async () => {
    const simulationId = '123e4567-e89b-42d3-a456-426614174000';

    const response = await request(app).get(`/api/fires/${simulationId}/state`);

    expect(response.status).toBe(200);
    expect(FireStateResponseSchema.parse(response.body)).toMatchObject({
      simulationId,
      asOf: expect.any(String),
      cells: [],
    });
  });

  it('returns persisted cell geometry and state for the requested simulation', async () => {
    const simulationId = '123e4567-e89b-42d3-a456-426614174001';
    const gridId = 'fire-state-api-grid';
    const cellId = `${gridId}:0:0`;
    await generateFireGrid(await createFireGridConfig(gridId, 1, 1));
    await db.execute(sql`
      INSERT INTO ${cellCombustions} (simulation_id, cell_id, ignited_at, burn_duration_ms)
      VALUES (${simulationId}, ${cellId}, CURRENT_TIMESTAMP - INTERVAL '1 second', 60000)
    `);

    const response = await request(app).get(`/api/fires/${simulationId}/state`);

    expect(response.status).toBe(200);
    expect(FireStateResponseSchema.parse(response.body)).toMatchObject({
      simulationId,
      cells: [
        {
          cellId,
          state: 'burning',
          geometry: { type: 'Polygon' },
        },
      ],
    });
  });

  it('rejects an invalid simulation ID', async () => {
    const response = await request(app).get('/api/fires/not-a-uuid/state');

    expect(response.status).toBe(400);
    expect(response.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      requestId: response.headers['x-request-id'],
    });
  });
});
