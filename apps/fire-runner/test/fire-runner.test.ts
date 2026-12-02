import { describe, expect, it } from 'vitest';
import { loadFireRunnerConfig, FireSimulation } from '../src/runner.js';
import { FireGrid } from '../src/grid.js';
import { FireGridResponseSchema } from '@spyro/contracts';
import { readFile } from 'node:fs/promises';

describe('Fire Runner Domain & Simulation Logic', () => {
  it('parses valid default config', () => {
    const config = loadFireRunnerConfig({});
    expect(config.apiBaseUrl).toBe('http://localhost:8080');
    expect(config.tickIntervalMs).toBe(500);
    expect(config.host).toBe('127.0.0.1');
  });

  it('listens on the configured host', () => {
    expect(loadFireRunnerConfig({ FIRE_RUNNER_HOST: '0.0.0.0' }).host).toBe('0.0.0.0');
  });

  it('ticks with a loaded grid without igniting a fire automatically', async () => {
    const config = loadFireRunnerConfig({});
    const scenario = JSON.parse(
      await readFile(
        new URL('../../../data/fixtures/fire-simulation/scenario.json', import.meta.url),
        'utf8',
      ),
    );
    const { cells } = FireGridResponseSchema.parse(scenario);
    const grid = new FireGrid(cells);
    const sim = new FireSimulation(config, grid);

    const step1 = sim.step();
    expect(step1.tick).toBe(1);
    expect(step1.burningCount).toBe(0);
    expect(step1.changedCellsCount).toBe(0);

    const step2 = sim.step();
    expect(step2.tick).toBe(2);
    expect(step2.burningCount).toBe(0);
    expect(step2.changedCellsCount).toBe(0);
    expect(sim.grid).toBe(grid);
    expect(sim.getConfig().tickIntervalMs).toBe(500);
  });
});
