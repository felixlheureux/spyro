import { describe, expect, it } from 'vitest';
import {
  FireGridResponseSchema,
  FireCombustionSchema,
  FireCombustionBatchRequestSchema,
  FireStartRequestSchema,
  FireStartResponseSchema,
  FireStateResponseSchema,
  type FireGridResponse,
} from '@spyro/contracts';
import scenario from '../../../../../../data/fixtures/fire-simulation/scenario.json' with { type: 'json' };

describe('Shared Fire Scenario Unit Tests', () => {
  it('validates the shared cells and ignition examples', () => {
    const grid: FireGridResponse = FireGridResponseSchema.parse({ cells: scenario.cells });
    const cells = grid.cells;
    const request = FireStartRequestSchema.parse(scenario.startRequest);
    const response = FireStartResponseSchema.parse(scenario.startResponse);
    const ignition = FireCombustionSchema.parse(scenario.initialCombustion);

    expect(cells).toHaveLength(3);
    expect(request).toEqual(scenario.startRequest);
    expect(cells.map((cell) => cell.cellId)).toContain(response.ignitionCellId);
    expect(ignition).toMatchObject({
      simulationId: response.simulationId,
      cellId: response.ignitionCellId,
      ignitedAt: response.ignitedAt,
    });
  });

  it('validates two shared combustion batches referencing distinct cells of one simulation', () => {
    const initial = FireCombustionSchema.parse(scenario.initialCombustion);
    const batches = scenario.batches.map((batch) => FireCombustionBatchRequestSchema.parse(batch));
    const combustions = [initial, ...batches.flatMap((batch) => batch.items)];
    const cellIds = scenario.cells.map((cell) => cell.cellId);

    expect(batches).toHaveLength(2);
    expect(new Set(combustions.map((combustion) => combustion.cellId)).size).toBe(
      combustions.length,
    );

    combustions.forEach((combustion) => {
      expect(combustion.simulationId).toBe(scenario.startResponse.simulationId);
      expect(cellIds).toContain(combustion.cellId);
    });
  });

  it('validates the shared state responses with matching simulation and cell geometries', () => {
    const grid = new Map(scenario.cells.map((cell) => [cell.cellId, cell]));
    const responses = Object.values(scenario.snapshots).map((snapshot) =>
      FireStateResponseSchema.parse(snapshot),
    );

    expect(scenario.snapshots.beforeIgnition.cells).toHaveLength(0);
    expect(scenario.snapshots.completed.cells).toHaveLength(scenario.cells.length);

    responses.forEach((response) => {
      expect(response.simulationId).toBe(scenario.startResponse.simulationId);

      response.cells.forEach((cell) => {
        expect(cell.geometry).toEqual(grid.get(cell.cellId)?.geometry);
      });
    });
  });
});
