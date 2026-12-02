import { beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { FireStateResponseSchema } from '@spyro/contracts';
import { parseISO } from 'date-fns';
import { db } from '../../../../test/support/test-db.js';
import { createFireGridConfig } from '../../../../test/support/fire-grid.js';
import { findFireGridCells, findFireState, generateFireGrid } from '../database.js';
import { cellCombustions, fireCells, fireCellStates } from '../schema.js';

const simulationA = '123e4567-e89b-42d3-a456-426614174000';
const simulationB = '123e4567-e89b-42d3-a456-426614174001';
const cellId = (column: number) => `combustion-grid:${column}:0`;

describe('combustion persistence and SQL display states', () => {
  beforeEach(async () => {
    await generateFireGrid(await createFireGridConfig('combustion-grid', 6));
  });

  it('enforces cell references, uniqueness and positive safe-integer durations', async () => {
    const insert = (id: string, duration: number | string = 5000) =>
      db.execute(sql`
      INSERT INTO ${cellCombustions} (simulation_id, cell_id, ignited_at, burn_duration_ms)
      VALUES (${simulationA}, ${id}, CURRENT_TIMESTAMP, ${duration})
    `);
    await expect(insert('missing-cell')).rejects.toMatchObject({ cause: { code: '23503' } });
    for (const duration of [0, -1, '9007199254740992']) {
      await expect(insert(cellId(0), duration)).rejects.toMatchObject({ cause: { code: '23514' } });
    }
    await expect(insert(cellId(0), '1.5')).rejects.toMatchObject({ cause: { code: '22P02' } });
    expect(await db.select().from(cellCombustions)).toEqual([]);

    await insert(cellId(0));
    await expect(insert(cellId(0))).rejects.toMatchObject({ cause: { code: '23505' } });
    await expect(db.delete(fireCells).where(eq(fireCells.id, cellId(0)))).rejects.toMatchObject({
      cause: { code: '23001' },
    });
    expect(await db.select().from(cellCombustions)).toHaveLength(1);
  });

  it('derives exact start/end boundaries on the real view using one database transaction clock', async () => {
    await db.transaction(async (transaction) => {
      // All dates are constructed in SQL relative to this transaction's fixed T.
      const offsets = [1, 0, -9999, -10000, -20000];
      for (let index = 0; index < offsets.length; index++) {
        await transaction.execute(sql`
          INSERT INTO ${cellCombustions} (simulation_id, cell_id, ignited_at, burn_duration_ms)
          VALUES (${simulationA}, ${cellId(index)},
            CURRENT_TIMESTAMP + ${offsets[index]} * INTERVAL '1 millisecond', 10000)
        `);
      }
      const before = await transaction.select().from(cellCombustions);
      const states = await transaction
        .select({ cellId: fireCellStates.cellId, state: fireCellStates.state })
        .from(fireCellStates)
        .where(eq(fireCellStates.simulationId, simulationA))
        .orderBy(fireCellStates.cellId);
      expect(states).toEqual([
        { cellId: cellId(1), state: 'burning' },
        { cellId: cellId(2), state: 'burning' },
        { cellId: cellId(3), state: 'burned' },
        { cellId: cellId(4), state: 'burned' },
      ]);
      const clocks = await transaction.execute(sql`
        SELECT bool_and(as_of = CURRENT_TIMESTAMP) AS same_clock FROM ${fireCellStates}
      `);
      expect(clocks.rows).toEqual([{ same_clock: true }]);
      expect(await transaction.select().from(cellCombustions)).toEqual(before);
    });
  });

  it('keeps multiple simulation histories and returns only the requested simulation', async () => {
    await db.execute(sql`
      INSERT INTO ${cellCombustions} (simulation_id, cell_id, ignited_at, burn_duration_ms)
      VALUES
        (${simulationA}, ${cellId(0)}, CURRENT_TIMESTAMP - INTERVAL '1 day', 5000),
        (${simulationB}, ${cellId(0)}, CURRENT_TIMESTAMP - INTERVAL '1 second', 3600000),
        (${simulationB}, ${cellId(1)}, CURRENT_TIMESTAMP + INTERVAL '1 day', 5000)
    `);
    const before = await db.select().from(cellCombustions);
    const a = FireStateResponseSchema.parse(await findFireState(simulationA));
    const b = FireStateResponseSchema.parse(await findFireState(simulationB));
    expect(a).toMatchObject({
      simulationId: simulationA,
      cells: [{ cellId: cellId(0), state: 'burned', geometry: { type: 'Polygon' } }],
    });
    expect(b).toMatchObject({
      simulationId: simulationB,
      cells: [{ cellId: cellId(0), state: 'burning', geometry: { type: 'Polygon' } }],
    });
    expect(await db.select().from(cellCombustions)).toEqual(before);
    expect(await generateFireGrid(await createFireGridConfig('combustion-grid', 6))).toEqual({
      cellCount: 6,
      insertedCount: 0,
    });
    expect(await db.select().from(cellCombustions)).toEqual(before);
  });

  it('provides database-derived UTC asOf even when no combustion is visible', async () => {
    await db.execute(sql`
      INSERT INTO ${cellCombustions} (simulation_id, cell_id, ignited_at, burn_duration_ms)
      VALUES (${simulationA}, ${cellId(0)}, CURRENT_TIMESTAMP + INTERVAL '1 day', 5000)
    `);
    for (const simulationId of [simulationA, simulationB]) {
      const before = await db.execute<{ milliseconds: string }>(sql`
        SELECT floor(EXTRACT(EPOCH FROM clock_timestamp()) * 1000)::text AS milliseconds
      `);
      const response = FireStateResponseSchema.parse(await findFireState(simulationId));
      const after = await db.execute<{ milliseconds: string }>(sql`
        SELECT floor(EXTRACT(EPOCH FROM clock_timestamp()) * 1000)::text AS milliseconds
      `);
      expect(response.cells).toEqual([]);
      expect(response.asOf).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
      const instant = parseISO(response.asOf).getTime();
      expect(instant).toBeGreaterThanOrEqual(Number(before.rows[0].milliseconds));
      expect(instant).toBeLessThanOrEqual(Number(after.rows[0].milliseconds));
    }
  });

  it('returns full state snapshots with more than 500 cells', async () => {
    const config = await createFireGridConfig('snapshot-grid', 23, 23);
    expect(await generateFireGrid(config)).toEqual({ cellCount: 529, insertedCount: 529 });
    const cells = await findFireGridCells(config.gridId);
    await db.insert(cellCombustions).values(
      cells.slice(0, 501).map((cell) => ({
        simulationId: simulationA,
        cellId: cell.cellId,
        ignitedAt: new Date('2020-01-01T00:00:00Z'),
        burnDurationMs: 1000,
      })),
    );
    const response = FireStateResponseSchema.parse(await findFireState(simulationA));
    expect(response.cells).toHaveLength(501);
    expect(response.cells.every((cell) => cell.state === 'burned')).toBe(true);
  });
});
