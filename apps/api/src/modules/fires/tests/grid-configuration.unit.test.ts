import { describe, expect, it } from 'vitest';
import { FireGridGenerationSchema, loadFireGridConfiguration } from '../grid.js';

describe('local fire grid configuration', () => {
  it('loads geographic fixtures and derives a distinct grid identity for each resolution', async () => {
    const standard = FireGridGenerationSchema.parse(await loadFireGridConfiguration());
    const finer = FireGridGenerationSchema.parse(await loadFireGridConfiguration(25));

    expect(standard.gridId).toBe('mt-utm18-50m-osm-v1');
    expect(standard.cellSizeMetres).toBe(50);
    expect(standard.waterAreas.length).toBeGreaterThan(0);
    expect(standard.waterCoverage).toEqual({
      type: 'Polygon',
      coordinates: [
        [
          [-74.531, 46.179],
          [-74.469, 46.179],
          [-74.469, 46.221],
          [-74.531, 46.221],
          [-74.531, 46.179],
        ],
      ],
    });
    expect(finer).toEqual({ ...standard, gridId: 'mt-utm18-25m-osm-v1', cellSizeMetres: 25 });
  });
});
