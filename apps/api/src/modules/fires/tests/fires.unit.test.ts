import { describe, expect, it } from 'vitest';
import {
  FireCellSchema,
  FireCombustionSchema,
  type FireCell,
  type FireCombustion,
} from '@spyro/contracts';

const validCell: FireCell = {
  cellId: 'example-grid-v1:0:0',
  column: 0,
  row: 0,
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [-74.5, 46.2],
        [-74.4995, 46.2],
        [-74.4995, 46.2005],
        [-74.5, 46.2005],
        [-74.5, 46.2],
      ],
    ],
  },
  isWater: false,
};

const innerRing: FireCell['geometry']['coordinates'][number] = [
  [-74.4999, 46.2001],
  [-74.4999, 46.2004],
  [-74.4996, 46.2004],
  [-74.4996, 46.2001],
  [-74.4999, 46.2001],
];

const validCombustion: FireCombustion = {
  simulationId: '550e8400-e29b-41d4-a716-446655440000',
  cellId: validCell.cellId,
  ignitedAt: '2026-11-11T12:00:00.000Z',
  burnDurationMs: 10000,
};

describe('Fire Cell Contract Unit Tests', () => {
  it('validates a correct fire cell contract structure', () => {
    const parsed = FireCellSchema.parse(validCell);

    expect(parsed).toEqual(validCell);
  });

  it('validates a fire cell identified as water', () => {
    const parsed = FireCellSchema.safeParse({
      ...validCell,
      isWater: true,
    });

    expect(parsed.success).toBe(true);
  });

  it('validates a fire cell polygon with a closed inner ring', () => {
    const parsed = FireCellSchema.safeParse({
      ...validCell,
      geometry: {
        ...validCell.geometry,
        coordinates: [...validCell.geometry.coordinates, innerRing],
      },
    });

    expect(parsed.success).toBe(true);
  });

  it('rejects fire cell with missing water classification', () => {
    const parsed = FireCellSchema.safeParse({
      cellId: validCell.cellId,
      column: validCell.column,
      row: validCell.row,
      geometry: validCell.geometry,
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire cell with non-boolean water classification', () => {
    const parsed = FireCellSchema.safeParse({
      ...validCell,
      isWater: 'false',
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire cell with blank cell identifier', () => {
    const parsed = FireCellSchema.safeParse({
      ...validCell,
      cellId: '   ',
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire cell with longitude outside valid bounds', () => {
    const parsed = FireCellSchema.safeParse({
      ...validCell,
      geometry: {
        ...validCell.geometry,
        coordinates: [
          [
            [-181, 46.2],
            [-74.4995, 46.2],
            [-74.4995, 46.2005],
            [-74.5, 46.2005],
            [-181, 46.2],
          ],
        ],
      },
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire cell with latitude outside valid bounds', () => {
    const parsed = FireCellSchema.safeParse({
      ...validCell,
      geometry: {
        ...validCell.geometry,
        coordinates: [
          [
            [-74.5, 91],
            [-74.4995, 46.2],
            [-74.4995, 46.2005],
            [-74.5, 46.2005],
            [-74.5, 91],
          ],
        ],
      },
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire cell with three-dimensional coordinates', () => {
    const parsed = FireCellSchema.safeParse({
      ...validCell,
      geometry: {
        ...validCell.geometry,
        coordinates: [
          [
            [-74.5, 46.2, 300],
            [-74.4995, 46.2, 300],
            [-74.4995, 46.2005, 300],
            [-74.5, 46.2005, 300],
            [-74.5, 46.2, 300],
          ],
        ],
      },
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire cell with a geometry type other than Polygon', () => {
    const parsed = FireCellSchema.safeParse({
      ...validCell,
      geometry: {
        ...validCell.geometry,
        type: 'LineString',
      },
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire cell polygon with no rings', () => {
    const parsed = FireCellSchema.safeParse({
      ...validCell,
      geometry: {
        ...validCell.geometry,
        coordinates: [],
      },
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire cell polygon with fewer than four positions in a ring', () => {
    const parsed = FireCellSchema.safeParse({
      ...validCell,
      geometry: {
        ...validCell.geometry,
        coordinates: [
          [
            [-74.5, 46.2],
            [-74.4995, 46.2],
            [-74.5, 46.2],
          ],
        ],
      },
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire cell polygon with an unclosed outer ring', () => {
    const parsed = FireCellSchema.safeParse({
      ...validCell,
      geometry: {
        ...validCell.geometry,
        coordinates: [
          [
            [-74.5, 46.2],
            [-74.4995, 46.2],
            [-74.4995, 46.2005],
            [-74.5, 46.2005],
            [-74.5, 46.20025],
          ],
        ],
      },
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire cell polygon with an unclosed inner ring', () => {
    const parsed = FireCellSchema.safeParse({
      ...validCell,
      geometry: {
        ...validCell.geometry,
        coordinates: [
          ...validCell.geometry.coordinates,
          [
            [-74.4999, 46.2001],
            [-74.4999, 46.2004],
            [-74.4996, 46.2004],
            [-74.4996, 46.2001],
            [-74.4998, 46.2001],
          ],
        ],
      },
    });

    expect(parsed.success).toBe(false);
  });
});

describe('Fire Combustion Contract Unit Tests', () => {
  it('validates a correct fire combustion contract structure', () => {
    const parsed = FireCombustionSchema.parse(validCombustion);

    expect(parsed).toEqual(validCombustion);
  });

  it('rejects fire combustion with invalid simulation identifier', () => {
    const parsed = FireCombustionSchema.safeParse({
      ...validCombustion,
      simulationId: 'not-a-uuid',
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire combustion with blank cell identifier', () => {
    const parsed = FireCombustionSchema.safeParse({
      ...validCombustion,
      cellId: '   ',
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire combustion with invalid ignition date', () => {
    const parsed = FireCombustionSchema.safeParse({
      ...validCombustion,
      ignitedAt: 'not-a-date',
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire combustion with a non-UTC ignition date', () => {
    const parsed = FireCombustionSchema.safeParse({
      ...validCombustion,
      ignitedAt: '2026-11-11T07:00:00.000-05:00',
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire combustion with zero burn duration', () => {
    const parsed = FireCombustionSchema.safeParse({
      ...validCombustion,
      burnDurationMs: 0,
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire combustion with negative burn duration', () => {
    const parsed = FireCombustionSchema.safeParse({
      ...validCombustion,
      burnDurationMs: -1000,
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire combustion with non-integer burn duration', () => {
    const parsed = FireCombustionSchema.safeParse({
      ...validCombustion,
      burnDurationMs: 1000.5,
    });

    expect(parsed.success).toBe(false);
  });
});
