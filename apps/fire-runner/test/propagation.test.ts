import { describe, expect, it } from 'vitest';
import { FireSimulation, loadFireRunnerConfig } from '../src/runner.js';
import { FireGrid } from '../src/grid.js';
import { calculateIgnitionDelayMs } from '../src/propagation.js';
import { landCell, weatherSnapshot } from './fixtures.js';

const now = 1794398400000;
function cell(column: number, row = 0, isWater = false) {
  return { ...landCell, cellId: `${column}:${row}`, column, row, isWater };
}
function start(cells: ReturnType<typeof cell>[], weather = weatherSnapshot) {
  const sim = new FireSimulation(loadFireRunnerConfig({}), new FireGrid(cells));
  const first = sim.ignite(cells[0].cellId, weather, now);
  sim.confirmCombustions(first.simulationId, [first.cellId]);
  return { sim, first };
}
function acknowledge(sim: FireSimulation) {
  const items = sim.pendingCombustions;
  if (items.length)
    sim.confirmCombustions(
      items[0].simulationId,
      items.map((item) => item.cellId),
    );
  return items;
}

describe('fire propagation', () => {
  it('reaches all eight neighbours with a longer delay along the diagonals', () => {
    const { sim, first } = start([
      cell(1, 1),
      cell(1, 0),
      cell(2, 1),
      cell(1, 2),
      cell(0, 1),
      cell(2, 2),
      cell(0, 2),
      cell(0, 0),
      cell(2, 0),
    ]);
    expect(sim.step(now + 3999)).toMatchObject({ burningCount: 1, changedCellsCount: 0 });
    expect(sim.pendingCombustions).toEqual([]);
    expect(sim.step(now + 4000)).toMatchObject({ burningCount: 5, changedCellsCount: 4 });
    const wave = acknowledge(sim);
    expect(wave.map((item) => item.cellId).sort()).toEqual(['0:1', '1:0', '1:2', '2:1']);
    expect(
      wave.every(
        (item) =>
          item.simulationId === first.simulationId &&
          item.burnDurationMs === 10000 &&
          item.ignitedAt === '2026-11-11T12:00:04.000Z',
      ),
    ).toBe(true);
    expect(sim.step(now + 5656).changedCellsCount).toBe(0);
    expect(sim.step(now + 5657)).toMatchObject({ burningCount: 9, changedCellsCount: 4 });
    expect(
      acknowledge(sim)
        .map((item) => item.cellId)
        .sort(),
    ).toEqual(['0:0', '0:2', '2:0', '2:2']);
  });

  it('does not accelerate or duplicate ignition when two neighbours are burning', () => {
    const { sim } = start([cell(0, 0), cell(1, 0), cell(0, 1), cell(1, 1)]);
    sim.step(now + 4000);
    acknowledge(sim);
    expect(sim.step(now + 5656).changedCellsCount).toBe(0);
    expect(sim.step(now + 5657).changedCellsCount).toBe(1);
    expect(acknowledge(sim).map((item) => item.cellId)).toEqual(['1:1']);
    expect(sim.step(now + 8000).changedCellsCount).toBe(0);
  });

  it.each([
    { corner: 'two water cells', sideCells: [cell(0, 1, true)] },
    { corner: 'water and a missing cell', sideCells: [] },
  ])('blocks a diagonal with $corner beside its corner', ({ sideCells }) => {
    const { sim } = start([
      cell(0),
      cell(1, 0, true),
      cell(2),
      cell(0, 2),
      cell(1, 1),
      ...sideCells,
    ]);
    expect(sim.step(now + 20000)).toMatchObject({ burningCount: 0, changedCellsCount: 0 });
    expect(sim.pendingCombustions).toEqual([]);
    expect(sim.ignite('2:0', weatherSnapshot, now + 20000).cellId).toBe('2:0');
  });

  it('can cross a diagonal with one land cell beside the corner', () => {
    const { sim } = start([cell(0), cell(1, 0, true), cell(0, 1), cell(1, 1)]);
    sim.step(now + 4000);
    expect(acknowledge(sim).map((item) => item.cellId)).toEqual(['0:1']);
    expect(sim.step(now + 5657).changedCellsCount).toBe(1);
    expect(acknowledge(sim).map((item) => item.cellId)).toEqual(['1:1']);
  });

  it.each([184.62, 200])(
    'omits upwind ignition when its delay reaches the burn duration (%s km/h)',
    (windSpeed) => {
      const { sim } = start([cell(0), cell(1)], {
        ...weatherSnapshot,
        windSpeed,
        windDirection: 90,
      });
      expect(sim.step(now + 10000)).toMatchObject({ burningCount: 0, changedCellsCount: 0 });
      expect(acknowledge(sim)).toEqual([]);
      expect(sim.currentFire).toEqual({ status: 'idle' });
    },
  );

  it('uses elapsed time rather than tick count and catches up late ticks with exact timestamps', () => {
    const cells = [cell(0), cell(1), cell(2), cell(3)];
    const weather = { ...weatherSnapshot, temperature: 40, humidity: 25, windSpeed: 80 };
    const regular = start(cells, weather).sim;
    const late = start(cells, weather).sim;
    const regularFacts = [];
    for (let elapsed = 500; elapsed <= 12000; elapsed += 500) {
      regular.step(now + elapsed);
      regularFacts.push(...acknowledge(regular));
    }
    expect(late.step(now + 12000)).toMatchObject({ burningCount: 3, changedCellsCount: 3 });
    const select = (items: typeof regularFacts) =>
      items.map(({ cellId, ignitedAt, burnDurationMs }) => ({ cellId, ignitedAt, burnDurationMs }));
    expect(select(acknowledge(late))).toEqual(select(regularFacts));
    expect(regularFacts.map((item) => item.ignitedAt)).toEqual([
      '2026-11-11T12:00:02.747Z',
      '2026-11-11T12:00:05.494Z',
      '2026-11-11T12:00:08.241Z',
    ]);
  });

  it('waits for the initial persistence acknowledgement before propagating', () => {
    const sim = new FireSimulation(loadFireRunnerConfig({}), new FireGrid([cell(0), cell(1)]));
    const first = sim.ignite('0:0', weatherSnapshot, now);
    expect(sim.step(now + 4000).changedCellsCount).toBe(0);
    expect(sim.pendingCombustions).toEqual([first]);
    sim.confirmCombustions(first.simulationId, [first.cellId]);
    expect(sim.step(now + 4000).changedCellsCount).toBe(1);
  });

  it('keeps the simulation active until all cells finish and all facts are acknowledged', () => {
    const { sim, first } = start([cell(0), cell(1), cell(2)]);
    expect(sim.step(now + 18000)).toMatchObject({ burningCount: 0, changedCellsCount: 2 });
    const pending = sim.pendingCombustions;
    expect(() => sim.ignite('0:0', weatherSnapshot, now + 18000)).toThrow(
      expect.objectContaining({ code: 'CONFLICT' }),
    );
    expect(sim.pendingCombustions).toEqual(pending);
    acknowledge(sim);
    expect(sim.step(now + 18000)).toMatchObject({ burningCount: 0, changedCellsCount: 0 });
    const next = sim.ignite('0:0', weatherSnapshot, now + 18000);
    expect(next.simulationId).not.toBe(first.simulationId);
  });

  it('never reignites a burned cell, even when a later neighbour is burning', () => {
    const { sim } = start([cell(0, 0), cell(1, 0), cell(1, 1), cell(0, 1)]);
    sim.step(now + 8000);
    expect(acknowledge(sim)).toHaveLength(3);
    expect(sim.step(now + 14000)).toMatchObject({ burningCount: 1, changedCellsCount: 0 });
    expect(sim.pendingCombustions).toEqual([]);
    expect(sim.step(now + 18000).burningCount).toBe(0);
  });
});

describe('weather effects on ignition delay', () => {
  it('isolates temperature at fixed humidity and wind', () => {
    const delayAt = (temperature: number) =>
      calculateIgnitionDelayMs(1, 0, { ...weatherSnapshot, temperature });
    expect(delayAt(-20)).toBeGreaterThan(4000);
    expect(delayAt(20)).toBe(4000);
    expect(delayAt(60)).toBeLessThan(4000);
    expect(delayAt(-50)).toBe(delayAt(-20));
  });

  it('isolates humidity at fixed temperature and wind', () => {
    const delayAt = (humidity: number) =>
      calculateIgnitionDelayMs(1, 0, { ...weatherSnapshot, humidity });
    expect(delayAt(0)).toBeLessThan(4000);
    expect(delayAt(50)).toBe(4000);
    expect(delayAt(100)).toBeGreaterThan(4000);
  });

  it('increases the downwind advantage and upwind delay with wind speed', () => {
    const delayAt = (columnOffset: number, windSpeed: number) =>
      calculateIgnitionDelayMs(columnOffset, 0, { ...weatherSnapshot, windSpeed });
    expect(delayAt(1, 80)).toBeLessThan(delayAt(1, 40));
    expect(delayAt(1, 40)).toBeLessThan(4000);
    expect(delayAt(-1, 40)).toBeGreaterThan(4000);
    expect(delayAt(-1, 80)).toBeGreaterThan(delayAt(-1, 40));
    expect(delayAt(-1, 80)).toBeLessThan(10000);
  });

  it('uses the direction the wind comes from and leaves crosswind speed unchanged', () => {
    const northWind = { ...weatherSnapshot, windSpeed: 80, windDirection: 0 };
    const southWind = { ...northWind, windDirection: 180 };
    expect(calculateIgnitionDelayMs(0, -1, northWind)).toBeLessThan(4000);
    expect(calculateIgnitionDelayMs(0, 1, northWind)).toBeGreaterThan(4000);
    expect(calculateIgnitionDelayMs(0, 1, southWind)).toBe(
      calculateIgnitionDelayMs(0, -1, northWind),
    );
    expect(calculateIgnitionDelayMs(1, 0, northWind)).toBe(4000);
    expect(calculateIgnitionDelayMs(1, 0, { ...northWind, windSpeed: 0 })).toBe(4000);
  });
});
