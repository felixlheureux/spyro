import { afterEach, describe, expect, it, vi } from 'vitest';
import { FireSimulation, loadFireRunnerConfig } from '../src/runner.js';
import { FireGrid } from '../src/grid.js';
import { landCell, waterCell, weatherSnapshot } from './fixtures.js';

const now = 1794398400000;
const simulation = () =>
  new FireSimulation(loadFireRunnerConfig({}), new FireGrid([landCell, waterCell]));

afterEach(() => vi.restoreAllMocks());

describe('current fire lifecycle', () => {
  it('reports idle before a fire is started', () => {
    expect(simulation().currentFire).toEqual({ status: 'idle' });
  });

  it('reports starting until the initial combustion is confirmed', () => {
    const sim = simulation();
    const first = sim.ignite('land', weatherSnapshot, now);

    expect(sim.currentFire).toEqual({ status: 'starting' });
    sim.step(now + 20000);
    expect(sim.currentFire).toEqual({ status: 'starting' });
    expect(sim.pendingCombustions).toEqual([first]);

    sim.confirmCombustions(first.simulationId, [first.cellId]);
    expect(sim.currentFire).toEqual({
      status: 'active',
      fire: {
        simulationId: first.simulationId,
        ignitionCellId: 'land',
        ignitedAt: first.ignitedAt,
        weather: weatherSnapshot,
      },
    });
    if (sim.currentFire.status !== 'active') throw new Error('Expected active fire');
    expect(Object.isFrozen(sim.currentFire.fire.weather)).toBe(true);
    expect(Object.isFrozen(sim.currentFire.fire.weather.sources)).toBe(true);
  });

  it('keeps the initial metadata after propagation while another persistence is pending', () => {
    const neighbour = { ...landCell, cellId: 'neighbour', column: 1 };
    const sim = new FireSimulation(loadFireRunnerConfig({}), new FireGrid([landCell, neighbour]));
    const first = sim.ignite('land', weatherSnapshot, now);
    sim.confirmCombustions(first.simulationId, ['land']);
    sim.step(now + 4000);

    expect(sim.pendingCombustions).toHaveLength(1);
    expect(sim.pendingCombustions[0].cellId).toBe('neighbour');
    expect(sim.currentFire).toEqual({
      status: 'active',
      fire: {
        simulationId: first.simulationId,
        ignitionCellId: 'land',
        ignitedAt: first.ignitedAt,
        weather: weatherSnapshot,
      },
    });

    sim.confirmCombustions(first.simulationId, ['neighbour']);
    sim.step(now + 14000);
    expect(sim.currentFire).toEqual({ status: 'idle' });
  });

  it('does not advance the simulation when the current fire is read', () => {
    const sim = simulation();
    const first = sim.ignite('land', weatherSnapshot, now);
    sim.confirmCombustions(first.simulationId, ['land']);
    vi.spyOn(Date, 'now').mockReturnValue(now + 20000);

    expect(sim.currentFire.status).toBe('active');
    expect(sim.pendingCombustions).toEqual([]);
    sim.step();
    expect(sim.currentFire).toEqual({ status: 'idle' });
  });
});
