import { describe, expect, it } from 'vitest';
import {
  FireCellSchema,
  FireGridResponseSchema,
  type FireCell,
  type FireGridResponse,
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

function createGridResponse(count: number): FireGridResponse {
  return {
    cells: Array.from({ length: count }, (_, column): FireCell => {
      const west = -74.5 + column * 0.0005;
      const east = west + 0.0005;

      return {
        ...validCell,
        cellId: `example-grid-v1:${column}:0`,
        column,
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [west, 46.2],
              [east, 46.2],
              [east, 46.2005],
              [west, 46.2005],
              [west, 46.2],
            ],
          ],
        },
      };
    }),
  };
}

describe('Fire Cell Grid Indices Contract Unit Tests', () => {
  it('validates a fire cell with zero column and row indices', () => {
    const parsed = FireCellSchema.parse(validCell);

    expect(parsed.column).toBe(0);
    expect(parsed.row).toBe(0);
  });

  it('rejects fire cell with missing column index', () => {
    const parsed = FireCellSchema.safeParse({
      cellId: validCell.cellId,
      row: validCell.row,
      geometry: validCell.geometry,
      isWater: validCell.isWater,
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire cell with missing row index', () => {
    const parsed = FireCellSchema.safeParse({
      cellId: validCell.cellId,
      column: validCell.column,
      geometry: validCell.geometry,
      isWater: validCell.isWater,
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire cell with negative column index', () => {
    const parsed = FireCellSchema.safeParse({
      ...validCell,
      column: -1,
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire cell with negative row index', () => {
    const parsed = FireCellSchema.safeParse({
      ...validCell,
      row: -1,
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire cell with non-integer column index', () => {
    const parsed = FireCellSchema.safeParse({
      ...validCell,
      column: 0.5,
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire cell with non-integer row index', () => {
    const parsed = FireCellSchema.safeParse({
      ...validCell,
      row: 0.5,
    });

    expect(parsed.success).toBe(false);
  });
});

describe('Fire Grid Response Contract Unit Tests', () => {
  it('validates a correct fire grid response contract structure', () => {
    const validGrid = createGridResponse(2);
    const parsed = FireGridResponseSchema.parse(validGrid);

    expect(parsed).toEqual(validGrid);
  });

  it('validates an empty fire grid response', () => {
    const parsed = FireGridResponseSchema.parse({ cells: [] });

    expect(parsed).toEqual({ cells: [] });
  });

  it('validates a fire grid response with missing positions near the boundary', () => {
    const grid = createGridResponse(4);
    const sparseGrid = { cells: [grid.cells[1], grid.cells[3]] };
    const parsed = FireGridResponseSchema.parse(sparseGrid);

    expect(parsed).toEqual(sparseGrid);
  });

  it('rejects fire grid response containing duplicate cell identifiers', () => {
    const grid = createGridResponse(2);
    const parsed = FireGridResponseSchema.safeParse({
      cells: grid.cells.map((cell) => ({
        ...cell,
        cellId: validCell.cellId,
      })),
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire grid response containing duplicate identifiers after trimming', () => {
    const grid = createGridResponse(2);
    const parsed = FireGridResponseSchema.safeParse({
      cells: grid.cells.map((cell, index) => ({
        ...cell,
        cellId: index === 0 ? validCell.cellId : ` ${validCell.cellId} `,
      })),
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire grid response containing duplicate column and row positions', () => {
    const grid = createGridResponse(2);
    const parsed = FireGridResponseSchema.safeParse({
      cells: grid.cells.map((cell) => ({
        ...cell,
        column: 0,
        row: 0,
      })),
    });

    expect(parsed.success).toBe(false);
  });

  it('validates a fire grid response with more than 500 cells', () => {
    const parsed = FireGridResponseSchema.parse(createGridResponse(501));

    expect(parsed.cells).toHaveLength(501);
  });
});
