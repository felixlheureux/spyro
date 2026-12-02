import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { sql } from 'drizzle-orm';
import { FireCombustionBatchResponseSchema, type FireCombustion } from '@spyro/contracts';
import { db } from '../../../../test/support/test-db.js';
import { createTestApp } from '../../../../test/support/test-app.js';
import { createFireGridConfig } from '../../../../test/support/fire-grid.js';
import { generateFireGrid } from '../database.js';
import { cellCombustions } from '../schema.js';

const app = createTestApp();
const gridId = 'mt-utm18-50m-osm-v1';
const first: FireCombustion = {
  simulationId: '123e4567-e89b-42d3-a456-426614174000',
  cellId: `${gridId}:0:0`,
  ignitedAt: '2026-11-11T12:00:00.123456Z',
  burnDurationMs: 10000,
};
const send = (items: FireCombustion[]) =>
  request(app).post('/api/fires/combustions').send({ items });

beforeEach(async () => {
  await generateFireGrid(await createFireGridConfig(gridId));
});

describe('combustion ingestion', () => {
  it('stores facts with microsecond precision and acknowledges an identical retry with zero inserts', async () => {
    const initial = await send([first]);
    expect(initial.status).toBe(201);
    expect(FireCombustionBatchResponseSchema.parse(initial.body)).toMatchObject({
      simulationId: first.simulationId,
      processedCount: 1,
    });
    const retry = await send([first]);
    expect(retry.status).toBe(201);
    expect(retry.body.processedCount).toBe(0);
    const facts = await db.execute(
      sql`SELECT to_char(ignited_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS instant FROM ${cellCombustions}`,
    );
    expect(facts.rows).toEqual([{ instant: first.ignitedAt }]);
  });

  it('handles concurrent identical submissions', async () => {
    const results = await Promise.all([send([first]), send([first])]);
    expect(results.map((result) => result.status)).toEqual([201, 201]);
    expect(results.map((result) => result.body.processedCount).sort()).toEqual([0, 1]);
    expect(await db.select().from(cellCombustions)).toHaveLength(1);
  });

  it.each([{ burnDurationMs: 10001 }, { ignitedAt: '2026-11-11T12:00:00.123457Z' }])(
    'rejects conflicting facts and rolls back other inserts: %j',
    async (change) => {
      await send([first]);
      const response = await send([
        { ...first, cellId: `${gridId}:1:0` },
        { ...first, ...change },
      ]);
      expect(response.status).toBe(409);
      expect(response.body.error).toMatchObject({
        code: 'CONFLICT',
        requestId: expect.any(String),
      });
      expect(await db.select().from(cellCombustions)).toHaveLength(1);
    },
  );

  it('rejects missing, water and legacy-grid cells', async () => {
    await db.execute(sql`UPDATE simulation_cells SET is_water = true WHERE "column" = 1`);
    await generateFireGrid(await createFireGridConfig('legacy-grid'));
    for (const cellId of ['missing', `${gridId}:1:0`, 'legacy-grid:0:0']) {
      const response = await send([{ ...first, cellId }]);
      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe('INVALID_IGNITION_LOCATION');
    }
    expect(await db.select().from(cellCombustions)).toEqual([]);
  });

  it('validates the write contract before changing the database', async () => {
    for (const items of [
      [],
      [{ ...first, burnDurationMs: 0 }],
      [first, first],
      [
        first,
        { ...first, cellId: `${gridId}:1:0`, simulationId: '123e4567-e89b-42d3-a456-426614174001' },
      ],
    ]) {
      const response = await send(items);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await db.select().from(cellCombustions)).toEqual([]);
  });
});
