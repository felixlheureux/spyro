import { FireGridResponseSchema, type FireCell } from '@spyro/contracts';
import type { Logger } from 'pino';

export class FireGrid {
  private readonly cellsById: Map<string, FireCell>;
  private readonly cellsByPosition: Map<string, FireCell>;

  constructor(cells: FireCell[]) {
    if (cells.length === 0) {
      throw new Error('Fire grid is empty. Run pnpm db:seed:grid before starting the runner.');
    }

    this.cellsById = new Map(cells.map((cell) => [cell.cellId, cell]));
    this.cellsByPosition = new Map(cells.map((cell) => [`${cell.column}:${cell.row}`, cell]));
  }

  get size(): number {
    return this.cellsById.size;
  }

  findById(cellId: string): FireCell | undefined {
    return this.cellsById.get(cellId);
  }

  findByPosition(column: number, row: number): FireCell | undefined {
    return this.cellsByPosition.get(`${column}:${row}`);
  }
}

export async function loadFireGrid(apiBaseUrl: string, logger?: Logger): Promise<FireGrid> {
  const maxAttempts = 10;
  for (let attempt = 1; ; attempt += 1) {
    let response: Response | undefined;
    let failure: unknown;
    try {
      response = await fetch(`${apiBaseUrl.replace(/\/$/, '')}/api/fires/grid`, {
        signal: AbortSignal.timeout(5000),
      });
    } catch (err) {
      failure = err;
    }

    if (response?.ok) {
      // Invalid data and empty grids require a fix, not another network attempt.
      const { cells } = FireGridResponseSchema.parse(await response.json());
      return new FireGrid(cells);
    }
    if (response) {
      failure = new Error(`Unable to load fire grid: HTTP ${response.status}`);
      if (response.status < 500 || response.status >= 600) throw failure;
      await response.body?.cancel();
    }
    if (attempt === maxAttempts) throw failure;
    logger?.warn(
      { err: failure, attempt, maxAttempts },
      'API not ready; retrying fire grid load in 1 s',
    );
    await new Promise<void>((resolve) => setTimeout(resolve, 1000));
  }
}
