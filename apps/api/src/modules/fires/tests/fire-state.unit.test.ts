import { describe, expect, it } from 'vitest';
import {
  FireCellStateSchema,
  FireStateCellSchema,
  FireStateResponseSchema,
  type FireCellState,
  type FireStateCell,
  type FireStateResponse,
} from '@spyro/contracts';

const burningState: FireCellState = 'burning';

const validStateCell: FireStateCell = {
  cellId: 'example-grid-v1:0:0',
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
  state: burningState,
};

const validStateResponse: FireStateResponse = {
  simulationId: '550e8400-e29b-41d4-a716-446655440000',
  asOf: '2026-11-11T12:00:00.000Z',
  cells: [
    validStateCell,
    {
      cellId: 'example-grid-v1:1:0',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-74.4995, 46.2],
            [-74.499, 46.2],
            [-74.499, 46.2005],
            [-74.4995, 46.2005],
            [-74.4995, 46.2],
          ],
        ],
      },
      state: 'burned',
    },
  ],
};

describe('Fire Cell State Contract Unit Tests', () => {
  it('validates the burning cell state', () => {
    const parsed = FireCellStateSchema.parse('burning');

    expect(parsed).toBe(burningState);
  });

  it('validates the burned cell state', () => {
    const parsed = FireCellStateSchema.parse('burned');

    expect(parsed).toBe('burned');
  });

  it('rejects an unknown fire cell state', () => {
    const parsed = FireCellStateSchema.safeParse('unburned');

    expect(parsed.success).toBe(false);
  });
});

describe('Fire State Cell Contract Unit Tests', () => {
  it('validates a correct fire state cell contract structure', () => {
    const parsed = FireStateCellSchema.parse(validStateCell);

    expect(parsed).toEqual(validStateCell);
  });

  it('rejects fire state cell with blank cell identifier', () => {
    const parsed = FireStateCellSchema.safeParse({
      ...validStateCell,
      cellId: '   ',
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire state cell with invalid geometry', () => {
    const parsed = FireStateCellSchema.safeParse({
      ...validStateCell,
      geometry: {
        type: 'Point',
        coordinates: [-74.49975, 46.20025],
      },
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire state cell with missing state', () => {
    const parsed = FireStateCellSchema.safeParse({
      cellId: validStateCell.cellId,
      geometry: validStateCell.geometry,
    });

    expect(parsed.success).toBe(false);
  });
});

describe('Fire State Response Contract Unit Tests', () => {
  it('validates a correct fire state response contract structure', () => {
    const parsed = FireStateResponseSchema.parse(validStateResponse);

    expect(parsed).toEqual(validStateResponse);
  });

  it('validates an empty fire state response with its consultation date', () => {
    const emptyResponse = {
      ...validStateResponse,
      cells: [],
    };
    const parsed = FireStateResponseSchema.parse(emptyResponse);

    expect(parsed).toEqual(emptyResponse);
  });

  it('rejects fire state response with missing consultation date', () => {
    const parsed = FireStateResponseSchema.safeParse({
      simulationId: validStateResponse.simulationId,
      cells: validStateResponse.cells,
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire state response with a non-UTC consultation date', () => {
    const parsed = FireStateResponseSchema.safeParse({
      ...validStateResponse,
      asOf: '2026-11-11T07:00:00.000-05:00',
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire state response with invalid simulation identifier', () => {
    const parsed = FireStateResponseSchema.safeParse({
      ...validStateResponse,
      simulationId: 'not-a-uuid',
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire state response containing duplicate cells', () => {
    const parsed = FireStateResponseSchema.safeParse({
      ...validStateResponse,
      cells: [validStateCell, { ...validStateCell }],
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire state response containing duplicate cells after trimming identifiers', () => {
    const parsed = FireStateResponseSchema.safeParse({
      ...validStateResponse,
      cells: [
        validStateCell,
        {
          ...validStateCell,
          cellId: ` ${validStateCell.cellId} `,
        },
      ],
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire state response containing a cell with an unknown state', () => {
    const parsed = FireStateResponseSchema.safeParse({
      ...validStateResponse,
      cells: [
        {
          ...validStateCell,
          state: 'unburned',
        },
      ],
    });

    expect(parsed.success).toBe(false);
  });

  it('validates a fire state response with more than 500 cells', () => {
    const parsed = FireStateResponseSchema.parse({
      ...validStateResponse,
      cells: Array.from({ length: 501 }, (_, index) => ({
        ...validStateCell,
        cellId: `example-grid-v1:${index}:0`,
      })),
    });

    expect(parsed.cells).toHaveLength(501);
  });
});
