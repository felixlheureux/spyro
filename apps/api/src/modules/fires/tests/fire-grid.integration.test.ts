import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { FireGridResponseSchema } from '@spyro/contracts';
import { createTestApp } from '../../../../test/support/test-app.js';
import { createFireGridConfig, metricRectangle } from '../../../../test/support/fire-grid.js';
import { generateFireGrid } from '../database.js';

const app = createTestApp();
const currentGridId = 'mt-utm18-50m-osm-v1';

describe('Fire Grid API Integration Flow', () => {
  it('returns the current grid with cell geometry and water classification', async () => {
    const config = await createFireGridConfig(currentGridId);
    config.waterAreas.push(await metricRectangle(536248.25, 5114154.25, 536298.25, 5114204.25));
    await generateFireGrid(config);

    const response = await request(app).get('/api/fires/grid');

    expect(response.status).toBe(200);
    const grid = FireGridResponseSchema.parse(response.body);
    expect(grid.cells).toEqual([
      {
        cellId: `${currentGridId}:0:0`,
        column: 0,
        row: 0,
        geometry: expect.objectContaining({ type: 'Polygon', coordinates: expect.any(Array) }),
        isWater: true,
      },
      {
        cellId: `${currentGridId}:1:0`,
        column: 1,
        row: 0,
        geometry: expect.objectContaining({ type: 'Polygon', coordinates: expect.any(Array) }),
        isWater: false,
      },
    ]);
  });

  it('excludes legacy grids and other resolutions from the current grid response', async () => {
    await generateFireGrid(await createFireGridConfig(currentGridId, 1, 1));
    await generateFireGrid(await createFireGridConfig('mt-utm18-50m-v1'));
    await generateFireGrid(await createFireGridConfig('mt-utm18-25m-osm-v1', 1, 1, 25));

    const response = await request(app).get('/api/fires/grid');

    expect(response.status).toBe(200);
    const grid = FireGridResponseSchema.parse(response.body);
    expect(grid.cells.map((cell) => cell.cellId)).toEqual([`${currentGridId}:0:0`]);
  });

  it('returns an empty grid when the current grid has not been seeded', async () => {
    await generateFireGrid(await createFireGridConfig('mt-utm18-50m-v1'));

    const response = await request(app).get('/api/fires/grid');

    expect(response.status).toBe(200);
    expect(FireGridResponseSchema.parse(response.body)).toEqual({ cells: [] });
  });
});
