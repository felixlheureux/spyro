import { describe, expect, it } from 'vitest';
import { FireCombustionSchema } from '@spyro/contracts';
import { FireSimulation, loadFireRunnerConfig } from '../src/runner.js';
import { FireGrid } from '../src/grid.js';
import { landCell, waterCell, weatherSnapshot } from './fixtures.js';

const now = 1794398400000;
const simulation = () =>
  new FireSimulation(loadFireRunnerConfig({}), new FireGrid([landCell, waterCell]));

describe('single-cell ignition', () => {
  it('generates a UUID and a 10-second combustion, reserving before confirmation', () => {
    const sim = simulation();
    const first = sim.ignite(landCell.cellId, weatherSnapshot, now);
    expect(FireCombustionSchema.parse(first)).toEqual({
      simulationId: expect.any(String),
      cellId: 'land',
      ignitedAt: '2026-11-11T12:00:00.000Z',
      burnDurationMs: 10000,
    });
    expect(sim.pendingCombustions).toEqual([first]);
    expect(() => sim.ignite('land', weatherSnapshot, now)).toThrow(
      expect.objectContaining({ code: 'CONFLICT', statusCode: 409 }),
    );
    expect(sim.step(now).burningCount).toBe(0);
    sim.confirmCombustions(first.simulationId, [first.cellId]);
    expect(sim.pendingCombustions).toEqual([]);
    expect(sim.step(now).burningCount).toBe(1);
    expect(() => sim.ignite('land', weatherSnapshot, now + 9999)).toThrow(
      expect.objectContaining({ code: 'CONFLICT' }),
    );
    expect(sim.step(now + 10000).burningCount).toBe(0);
    expect(sim.ignite('land', weatherSnapshot, now + 10000).simulationId).not.toBe(
      first.simulationId,
    );
  });

  it('keeps an unconfirmed reservation even beyond the combustion duration', () => {
    const sim = simulation();
    const first = sim.ignite('land', weatherSnapshot, now);
    sim.step(now + 20000);
    expect(sim.pendingCombustions).toEqual([first]);
    expect(() => sim.ignite('land', weatherSnapshot, now + 20000)).toThrow(
      expect.objectContaining({ code: 'CONFLICT' }),
    );
    sim.confirmCombustions(first.simulationId, [first.cellId]);
    expect(sim.step(now + 20000).burningCount).toBe(0);
  });

  it.each(['water', 'missing'])('refuses %s without reserving a simulation', (cellId) => {
    const sim = simulation();
    expect(() => sim.ignite(cellId, weatherSnapshot, now)).toThrow(
      expect.objectContaining({ code: 'INVALID_IGNITION_LOCATION', statusCode: 422 }),
    );
    expect(sim.pendingCombustions).toEqual([]);
    expect(sim.ignite('land', weatherSnapshot, now).cellId).toBe('land');
  });

  it('does not confirm a different simulation', () => {
    const sim = simulation();
    sim.ignite('land', weatherSnapshot, now);
    expect(() => sim.confirmCombustions('another-id', ['land'])).toThrow(
      'Cannot confirm another simulation',
    );
    expect(sim.pendingCombustions).toHaveLength(1);
  });
});
