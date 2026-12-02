import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import type {
  ApiErrorCode,
  FireCombustion,
  FireCurrentResponse,
  FireWeatherSnapshot,
} from '@spyro/contracts';
import type { FireGrid } from './grid.js';
import { calculateIgnitionDelayMs } from './propagation.js';

export const FireRunnerConfigSchema = z.object({
  apiBaseUrl: z.string().url().default('http://localhost:8080'),
  tickIntervalMs: z.coerce.number().positive().default(500),
  port: z.coerce.number().int().min(1).max(65535).default(8081),
  // Loopback by default; containers set 0.0.0.0 so the API can reach the runner.
  host: z.string().min(1).default('127.0.0.1'),
});

export type FireRunnerConfig = z.infer<typeof FireRunnerConfigSchema>;

export function loadFireRunnerConfig(env: NodeJS.ProcessEnv = process.env): FireRunnerConfig {
  if (env === process.env) {
    try {
      process.loadEnvFile?.();
    } catch {
      try {
        process.loadEnvFile?.('../../.env');
      } catch {
        // Fallback to existing process.env
      }
    }
  }

  return FireRunnerConfigSchema.parse({
    apiBaseUrl: env.API_BASE_URL,
    tickIntervalMs: env.FIRE_TICK_INTERVAL_MS,
    port: env.FIRE_RUNNER_PORT,
    host: env.FIRE_RUNNER_HOST,
  });
}

export interface FireState {
  tick: number;
  burningCount: number;
  changedCellsCount: number;
}

export class FireCommandError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

export class FireSimulation {
  private tickCount = 0;
  private lastStoppedId?: string;
  private active?: {
    simulationId: string;
    ignitionCellId: string;
    ignitedAt: string;
    weather: FireWeatherSnapshot;
    initialConfirmed: boolean;
    stopRequested: boolean;
    combustions: Map<string, { combustion: FireCombustion; ignitedAtMs: number }>;
    scheduled: Map<string, number>;
    pending: Map<string, FireCombustion>;
  };
  constructor(
    private readonly config: FireRunnerConfig,
    readonly grid: FireGrid,
  ) {}

  ignite(cellId: string, weather: FireWeatherSnapshot, now = Date.now()): FireCombustion {
    this.advance(now);
    if (this.active) {
      throw new FireCommandError(
        'CONFLICT',
        409,
        'A fire is already active or awaiting persistence.',
      );
    }
    const cell = this.grid.findById(cellId);
    if (!cell || cell.isWater) {
      throw new FireCommandError(
        'INVALID_IGNITION_LOCATION',
        422,
        'Choose a land cell from the loaded grid.',
      );
    }
    // Reserve synchronously before any persistence request can yield.
    this.active = {
      simulationId: randomUUID(),
      ignitionCellId: cellId,
      ignitedAt: new Date(now).toISOString(),
      weather: Object.freeze({
        ...weather,
        sources: Object.freeze({ ...weather.sources }),
      }),
      initialConfirmed: false,
      stopRequested: false,
      combustions: new Map(),
      scheduled: new Map(),
      pending: new Map(),
    };
    return this.igniteCell(cellId, now);
  }

  get currentFire(): FireCurrentResponse {
    if (!this.active) return { status: 'idle' };
    if (!this.active.initialConfirmed) return { status: 'starting' };
    return {
      status: 'active',
      fire: {
        simulationId: this.active.simulationId,
        ignitionCellId: this.active.ignitionCellId,
        ignitedAt: this.active.ignitedAt,
        weather: this.active.weather,
      },
    };
  }

  get pendingCombustions(): FireCombustion[] {
    return this.active ? [...this.active.pending.values()] : [];
  }

  requestStop(simulationId: string): boolean {
    if (this.lastStoppedId === simulationId) return false;
    if (this.active?.simulationId !== simulationId) {
      throw new FireCommandError('SIMULATION_NOT_FOUND', 404, 'Simulation not found.');
    }
    this.active.stopRequested = true;
    this.active.scheduled.clear();
    return true;
  }

  confirmStop(simulationId: string): void {
    // A delayed acknowledgement or retry for A must never release a newer fire B.
    if (this.lastStoppedId === simulationId) return;
    if (this.active?.simulationId !== simulationId) {
      throw new FireCommandError('SIMULATION_NOT_FOUND', 404, 'Simulation not found.');
    }
    if (!this.active.stopRequested || this.active.pending.size > 0) {
      throw new Error('Cannot confirm stop before pending combustions are persisted.');
    }
    this.active = undefined;
    this.lastStoppedId = simulationId;
  }

  confirmCombustions(simulationId: string, cellIds: string[]): void {
    if (this.active?.simulationId !== simulationId) {
      throw new Error('Cannot confirm another simulation.');
    }
    for (const cellId of cellIds) {
      if (!this.active.pending.has(cellId))
        throw new Error('Cannot confirm an unknown combustion.');
    }
    for (const cellId of cellIds) this.active.pending.delete(cellId);
    if (cellIds.length > 0) this.active.initialConfirmed = true;
  }

  private igniteCell(cellId: string, ignitedAtMs: number): FireCombustion {
    const active = this.active!;
    // The weather affects how fast the fire reaches neighbours. All land cells burn for 10 s.
    const combustion: FireCombustion = {
      simulationId: active.simulationId,
      cellId,
      ignitedAt: new Date(ignitedAtMs).toISOString(),
      burnDurationMs: 10000,
    };
    active.combustions.set(cellId, { combustion, ignitedAtMs });
    active.pending.set(cellId, combustion);
    active.scheduled.delete(cellId);

    const cell = this.grid.findById(cellId)!;
    for (const [columnOffset, rowOffset] of [
      [0, 1],
      [1, 1],
      [1, 0],
      [1, -1],
      [0, -1],
      [-1, -1],
      [-1, 0],
      [-1, 1],
    ]) {
      const neighbour = this.grid.findByPosition(cell.column + columnOffset, cell.row + rowOffset);
      if (!neighbour || neighbour.isWater || active.combustions.has(neighbour.cellId)) continue;
      if (columnOffset !== 0 && rowOffset !== 0) {
        const horizontal = this.grid.findByPosition(cell.column + columnOffset, cell.row);
        const vertical = this.grid.findByPosition(cell.column, cell.row + rowOffset);
        // A diagonal needs at least one land cell beside the shared corner.
        if (horizontal?.isWater !== false && vertical?.isWater !== false) continue;
      }

      const delayMs = calculateIgnitionDelayMs(columnOffset, rowOffset, active.weather);
      if (delayMs >= combustion.burnDurationMs) continue;
      const ignitionTime = ignitedAtMs + delayMs;
      const existing = active.scheduled.get(neighbour.cellId);
      if (existing === undefined || ignitionTime < existing) {
        active.scheduled.set(neighbour.cellId, ignitionTime);
      }
    }
    return combustion;
  }

  private burningCount(now: number): number {
    if (!this.active?.initialConfirmed) return 0;
    let count = 0;
    for (const { combustion, ignitedAtMs } of this.active.combustions.values()) {
      if (now - ignitedAtMs < combustion.burnDurationMs) count += 1;
    }
    return count;
  }

  private advance(now: number): number {
    const active = this.active;
    if (active?.stopRequested) {
      if (active.pending.size === 0) this.confirmStop(active.simulationId);
      return 0;
    }
    if (!active?.initialConfirmed) return 0;
    let changed = 0;
    // Process due waves at their actual ignition times, even when a tick is late.
    // This keeps the result independent of HTTP latency and tick frequency.
    while (active.scheduled.size > 0) {
      let nextTime = Infinity;
      for (const time of active.scheduled.values()) nextTime = Math.min(nextTime, time);
      if (nextTime > now) break;
      const due = [...active.scheduled].filter(([, time]) => time === nextTime);
      for (const [cellId] of due) {
        this.igniteCell(cellId, nextTime);
        changed += 1;
      }
    }
    if (active.scheduled.size === 0 && active.pending.size === 0 && this.burningCount(now) === 0) {
      this.active = undefined;
    }
    return changed;
  }

  step(now = Date.now()): FireState {
    const changed = this.advance(now);
    this.tickCount += 1;
    return {
      tick: this.tickCount,
      burningCount: this.burningCount(now),
      changedCellsCount: changed,
    };
  }

  getConfig(): FireRunnerConfig {
    return this.config;
  }
}
