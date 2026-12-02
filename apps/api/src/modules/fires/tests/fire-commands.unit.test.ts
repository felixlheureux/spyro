import { describe, expect, it } from 'vitest';
import {
  FireStartRequestSchema,
  FireStartResponseSchema,
  FireCurrentResponseSchema,
  FireStopResponseSchema,
  FireCombustionBatchRequestSchema,
  FireCombustionBatchResponseSchema,
  type FireStartRequest,
  type FireStartResponse,
  type FireWeatherSelection,
  type FireWeatherSnapshot,
  type FireCombustion,
  type FireCombustionBatchRequest,
  type FireCombustionBatchResponse,
} from '@spyro/contracts';

const validWeather: FireWeatherSnapshot = {
  observedAt: '2026-11-11T12:00:00.000Z',
  temperature: 18.5,
  humidity: 45,
  windSpeed: 12,
  windDirection: 270,
  sources: {
    temperature: 'historical',
    humidity: 'historical',
    wind: 'historical',
  },
};

const validStartRequest: FireStartRequest = {
  ignitionPoint: {
    type: 'Point',
    coordinates: [-74.49975, 46.20025],
  },
  weather: validWeather,
};

const validWeatherSelection: FireWeatherSelection = {
  temperature: { source: 'historical' },
  humidity: { source: 'custom', valuePercent: 50 },
  wind: { source: 'custom', speedKmh: 12, directionDegrees: 270 },
};

const validStartResponse: FireStartResponse = {
  simulationId: '550e8400-e29b-41d4-a716-446655440000',
  ignitionCellId: 'example-grid-v1:0:0',
  ignitedAt: '2026-11-11T12:00:00.000Z',
  weather: validWeather,
};

const validCombustion: FireCombustion = {
  simulationId: validStartResponse.simulationId,
  cellId: validStartResponse.ignitionCellId,
  ignitedAt: validStartResponse.ignitedAt,
  burnDurationMs: 10000,
};

const validBatchResponse: FireCombustionBatchResponse = {
  simulationId: validStartResponse.simulationId,
  processedCount: 2,
  ingestedAt: '2026-11-11T12:00:01.000Z',
};

function createBatchRequest(count: number): FireCombustionBatchRequest {
  return {
    items: Array.from({ length: count }, (_, index) => ({
      ...validCombustion,
      cellId: `example-grid-v1:${index}:0`,
    })),
  };
}

describe('Fire Start Request Contract Unit Tests', () => {
  it('validates a correct fire start request contract structure', () => {
    const parsed = FireStartRequestSchema.parse(validStartRequest);

    expect(parsed).toEqual(validStartRequest);
  });

  it('validates a start request with a weather selection', () => {
    const request = {
      ignitionPoint: validStartRequest.ignitionPoint,
      weatherSelection: validWeatherSelection,
    };

    expect(FireStartRequestSchema.parse(request)).toEqual(request);
  });

  it('rejects a start request containing both a snapshot and a weather selection', () => {
    expect(
      FireStartRequestSchema.safeParse({
        ...validStartRequest,
        weatherSelection: validWeatherSelection,
      }).success,
    ).toBe(false);
  });

  it('rejects fire start request with missing ignition point', () => {
    const parsed = FireStartRequestSchema.safeParse({});

    expect(parsed.success).toBe(false);
  });

  it('rejects fire start request with longitude outside valid bounds', () => {
    const parsed = FireStartRequestSchema.safeParse({
      ignitionPoint: {
        type: 'Point',
        coordinates: [-181, 46.20025],
      },
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire start request with latitude outside valid bounds', () => {
    const parsed = FireStartRequestSchema.safeParse({
      ignitionPoint: {
        type: 'Point',
        coordinates: [-74.49975, 91],
      },
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire start request with a geometry type other than Point', () => {
    const parsed = FireStartRequestSchema.safeParse({
      ignitionPoint: {
        ...validStartRequest.ignitionPoint,
        type: 'LineString',
      },
    });

    expect(parsed.success).toBe(false);
  });
});

describe('Fire Start Response Contract Unit Tests', () => {
  it('validates a correct fire start response contract structure', () => {
    const parsed = FireStartResponseSchema.parse(validStartResponse);

    expect(parsed).toEqual(validStartResponse);
  });

  it('rejects fire start response with invalid simulation identifier', () => {
    const parsed = FireStartResponseSchema.safeParse({
      ...validStartResponse,
      simulationId: 'not-a-uuid',
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire start response with blank ignition cell identifier', () => {
    const parsed = FireStartResponseSchema.safeParse({
      ...validStartResponse,
      ignitionCellId: '   ',
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire start response with a non-UTC ignition date', () => {
    const parsed = FireStartResponseSchema.safeParse({
      ...validStartResponse,
      ignitedAt: '2026-11-11T07:00:00.000-05:00',
    });

    expect(parsed.success).toBe(false);
  });
});

describe('Fire Stop Response Contract Unit Tests', () => {
  it('validates the stopped simulation identifier', () => {
    const response = { simulationId: validStartResponse.simulationId };
    expect(FireStopResponseSchema.parse(response)).toEqual(response);
  });

  it('rejects a missing simulation identifier', () => {
    expect(FireStopResponseSchema.safeParse({}).success).toBe(false);
  });

  it('rejects an invalid simulation identifier', () => {
    expect(FireStopResponseSchema.safeParse({ simulationId: 'invalid' }).success).toBe(false);
  });
});

describe('Fire Current Response Contract Unit Tests', () => {
  it.each(['idle', 'starting'] as const)(
    'validates the %s response without fire metadata',
    (status) => {
      expect(FireCurrentResponseSchema.parse({ status })).toEqual({ status });
    },
  );

  it('validates an active response with the confirmed initial fire', () => {
    const response = { status: 'active', fire: validStartResponse };
    expect(FireCurrentResponseSchema.parse(response)).toEqual(response);
  });

  it('rejects an active response without fire metadata', () => {
    expect(FireCurrentResponseSchema.safeParse({ status: 'active' }).success).toBe(false);
  });

  it('rejects invalid fire metadata in an active response', () => {
    expect(
      FireCurrentResponseSchema.safeParse({
        status: 'active',
        fire: { ...validStartResponse, simulationId: 'not-a-uuid' },
      }).success,
    ).toBe(false);
  });

  it('rejects an unknown current fire status', () => {
    expect(FireCurrentResponseSchema.safeParse({ status: 'unavailable' }).success).toBe(false);
  });
});

describe('Fire Combustion Batch Request Contract Unit Tests', () => {
  it('validates a correct fire combustion batch request contract structure', () => {
    const validBatch = createBatchRequest(2);
    const parsed = FireCombustionBatchRequestSchema.parse(validBatch);

    expect(parsed).toEqual(validBatch);
  });

  it('validates a fire combustion batch request with 500 items', () => {
    const parsed = FireCombustionBatchRequestSchema.safeParse(createBatchRequest(500));

    expect(parsed.success).toBe(true);
  });

  it('rejects fire combustion batch request with no items', () => {
    const parsed = FireCombustionBatchRequestSchema.safeParse(createBatchRequest(0));

    expect(parsed.success).toBe(false);
  });

  it('rejects fire combustion batch request with more than 500 items', () => {
    const parsed = FireCombustionBatchRequestSchema.safeParse(createBatchRequest(501));

    expect(parsed.success).toBe(false);
  });

  it('rejects fire combustion batch request with an invalid combustion', () => {
    const parsed = FireCombustionBatchRequestSchema.safeParse({
      items: [
        {
          ...validCombustion,
          burnDurationMs: 0,
        },
      ],
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire combustion batch request containing different simulations', () => {
    const parsed = FireCombustionBatchRequestSchema.safeParse({
      items: [
        validCombustion,
        {
          ...validCombustion,
          simulationId: '550e8400-e29b-41d4-a716-446655440001',
          cellId: 'example-grid-v1:1:0',
        },
      ],
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire combustion batch request containing duplicate cells', () => {
    const parsed = FireCombustionBatchRequestSchema.safeParse({
      items: [validCombustion, { ...validCombustion }],
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire combustion batch request containing duplicate cells after trimming identifiers', () => {
    const parsed = FireCombustionBatchRequestSchema.safeParse({
      items: [
        validCombustion,
        {
          ...validCombustion,
          cellId: ` ${validCombustion.cellId} `,
        },
      ],
    });

    expect(parsed.success).toBe(false);
  });
});

describe('Fire Combustion Batch Response Contract Unit Tests', () => {
  it('validates a fire combustion batch response with no new insertions', () => {
    const parsed = FireCombustionBatchResponseSchema.safeParse({
      ...validBatchResponse,
      processedCount: 0,
    });

    expect(parsed.success).toBe(true);
  });

  it('validates a fire combustion batch response with 500 new insertions', () => {
    const parsed = FireCombustionBatchResponseSchema.safeParse({
      ...validBatchResponse,
      processedCount: 500,
    });

    expect(parsed.success).toBe(true);
  });

  it('rejects fire combustion batch response with negative processed count', () => {
    const parsed = FireCombustionBatchResponseSchema.safeParse({
      ...validBatchResponse,
      processedCount: -1,
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire combustion batch response with processed count above 500', () => {
    const parsed = FireCombustionBatchResponseSchema.safeParse({
      ...validBatchResponse,
      processedCount: 501,
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire combustion batch response with non-integer processed count', () => {
    const parsed = FireCombustionBatchResponseSchema.safeParse({
      ...validBatchResponse,
      processedCount: 1.5,
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire combustion batch response with invalid simulation identifier', () => {
    const parsed = FireCombustionBatchResponseSchema.safeParse({
      ...validBatchResponse,
      simulationId: 'not-a-uuid',
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects fire combustion batch response with a non-UTC ingestion date', () => {
    const parsed = FireCombustionBatchResponseSchema.safeParse({
      ...validBatchResponse,
      ingestedAt: '2026-11-11T07:00:01.000-05:00',
    });

    expect(parsed.success).toBe(false);
  });
});
