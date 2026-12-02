import { afterEach, describe, expect, it, vi } from 'vitest';
import { FireSimulation, loadFireRunnerConfig } from '../src/runner.js';
import { FireGrid } from '../src/grid.js';
import { landCell, weatherSnapshot } from './fixtures.js';

const now = 1794398400000;
const unknownId = '550e8400-e29b-41d4-a716-446655440000';
const simulation = () =>
  new FireSimulation(
    loadFireRunnerConfig({}),
    new FireGrid([landCell, { ...landCell, cellId: 'neighbour', column: 1 }]),
  );

afterEach(() => vi.restoreAllMocks());

describe('fire stop lifecycle', () => {
  it('cancels scheduled propagation without advancing the fire and allows a new UUID', () => {
    const sim = simulation();
    const first = sim.ignite('land', weatherSnapshot, now);
    sim.confirmCombustions(first.simulationId, ['land']);
    vi.spyOn(Date, 'now').mockReturnValue(now + 8000);

    expect(sim.requestStop(first.simulationId)).toBe(true);
    expect(sim.pendingCombustions).toEqual([]);
    sim.confirmStop(first.simulationId);
    expect(sim.step(now + 8000).changedCellsCount).toBe(0);
    expect(sim.currentFire).toEqual({ status: 'idle' });
    expect(sim.ignite('land', weatherSnapshot, now + 8000).simulationId).not.toBe(
      first.simulationId,
    );
  });

  it('retains calculated facts and reserves the fire until their persistence is confirmed', () => {
    const sim = simulation();
    const first = sim.ignite('land', weatherSnapshot, now);
    sim.confirmCombustions(first.simulationId, ['land']);
    sim.step(now + 4000);
    const pending = sim.pendingCombustions;

    sim.requestStop(first.simulationId);
    expect(sim.step(now + 100000).changedCellsCount).toBe(0);
    expect(sim.pendingCombustions).toEqual(pending);
    expect(sim.currentFire.status).toBe('active');
    expect(() => sim.confirmStop(first.simulationId)).toThrow('pending combustions');
    expect(() => sim.ignite('land', weatherSnapshot, now + 100000)).toThrow(
      expect.objectContaining({ code: 'CONFLICT' }),
    );

    sim.confirmCombustions(first.simulationId, ['neighbour']);
    sim.confirmStop(first.simulationId);
    expect(sim.currentFire).toEqual({ status: 'idle' });
    expect(sim.pendingCombustions).toEqual([]);
  });

  it('releases a stopped reservation when a later tick finishes persistence', () => {
    const sim = simulation();
    const first = sim.ignite('land', weatherSnapshot, now);
    sim.requestStop(first.simulationId);
    sim.step(now + 100000);
    expect(sim.currentFire).toEqual({ status: 'starting' });
    expect(sim.pendingCombustions).toEqual([first]);

    sim.confirmCombustions(first.simulationId, ['land']);
    expect(sim.step(now + 100000).changedCellsCount).toBe(0);
    expect(sim.currentFire).toEqual({ status: 'idle' });
    expect(sim.requestStop(first.simulationId)).toBe(false);
  });

  it('rejects an unknown simulation without interrupting the active fire', () => {
    const sim = simulation();
    const first = sim.ignite('land', weatherSnapshot, now);
    sim.confirmCombustions(first.simulationId, ['land']);

    expect(() => sim.requestStop(unknownId)).toThrow(
      expect.objectContaining({ code: 'SIMULATION_NOT_FOUND', statusCode: 404 }),
    );
    expect(sim.step(now + 4000).changedCellsCount).toBe(1);
    expect(sim.pendingCombustions[0].cellId).toBe('neighbour');
  });

  it('keeps a newer fire intact after a repeated stop or delayed confirmation of the previous fire', () => {
    const sim = simulation();
    const first = sim.ignite('land', weatherSnapshot, now);
    sim.confirmCombustions(first.simulationId, ['land']);
    sim.requestStop(first.simulationId);
    sim.confirmStop(first.simulationId);
    const second = sim.ignite('land', weatherSnapshot, now + 1000);

    expect(sim.requestStop(first.simulationId)).toBe(false);
    sim.confirmStop(first.simulationId);
    expect(() => sim.confirmCombustions(first.simulationId, ['land'])).toThrow(
      'Cannot confirm another simulation',
    );
    expect(sim.pendingCombustions).toEqual([second]);
    sim.confirmCombustions(second.simulationId, ['land']);
    expect(sim.currentFire).toMatchObject({
      status: 'active',
      fire: { simulationId: second.simulationId },
    });
    expect(sim.step(now + 5000).changedCellsCount).toBe(1);
  });

  it('rejects an unknown stop while idle', () => {
    const sim = simulation();
    expect(() => sim.requestStop(unknownId)).toThrow(
      expect.objectContaining({ code: 'SIMULATION_NOT_FOUND', statusCode: 404 }),
    );
    expect(() => sim.confirmStop(unknownId)).toThrow(
      expect.objectContaining({ code: 'SIMULATION_NOT_FOUND', statusCode: 404 }),
    );
  });

  it('does not confirm a stop that was never requested', () => {
    const sim = simulation();
    const first = sim.ignite('land', weatherSnapshot, now);
    sim.confirmCombustions(first.simulationId, ['land']);
    expect(() => sim.confirmStop(first.simulationId)).toThrow('pending combustions');
    expect(sim.currentFire.status).toBe('active');
  });
});
