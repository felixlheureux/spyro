import { describe, expect, it } from 'vitest';
import {
  SensorSchema,
  TelemetryBatchRequestSchema,
  TelemetryReadingSchema,
  TelemetryHistoryQuerySchema,
  TelemetryHistoryResponseSchema,
} from '@spyro/contracts';
import { createSensorData, createTelemetryData } from '../../../../test/support/factories.js';

describe('Sensors Module Unit Tests', () => {
  it('validates a correct sensor contract structure', () => {
    const rawSensor = createSensorData({
      code: 'UNIT-SN-01',
      location: {
        type: 'Point',
        coordinates: [-74.505, 46.205],
      },
    });

    const parsed = SensorSchema.safeParse(rawSensor);
    expect(parsed.success).toBe(true);
  });

  it('rejects sensor with invalid coordinate values', () => {
    const invalidSensor = {
      id: '550e8400-e29b-41d4-a716-446655440000',
      code: 'BAD-SN',
      location: {
        type: 'Point',
        coordinates: [-200, 95], // Invalid longitude and latitude
      },
      disabledAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const parsed = SensorSchema.safeParse(invalidSensor);
    expect(parsed.success).toBe(false);
  });

  it('validates telemetry reading constraints', () => {
    const rawTelemetry = createTelemetryData('550e8400-e29b-41d4-a716-446655440000', {
      temperature: 32.4,
      humidity: 40.5,
      windSpeed: 15.2,
      windDirection: 180,
      battery: 98,
    });

    const parsed = TelemetryReadingSchema.safeParse(rawTelemetry);
    expect(parsed.success).toBe(true);
  });

  it('rejects telemetry with invalid battery percentages or wind directions', () => {
    const invalidTelemetry = {
      id: '550e8400-e29b-41d4-a716-446655440001',
      sensorId: '550e8400-e29b-41d4-a716-446655440000',
      observedAt: new Date().toISOString(),
      temperature: 20,
      humidity: 50,
      windSpeed: 5,
      windDirection: 450, // Invalid: > 360
      smoke: 0.01,
      battery: 150, // Invalid: > 100
      createdAt: new Date().toISOString(),
    };

    const parsed = TelemetryReadingSchema.safeParse(invalidTelemetry);
    expect(parsed.success).toBe(false);
  });

  it('validates a telemetry batch request schema', () => {
    const validBatch = {
      items: [
        {
          sensorId: '550e8400-e29b-41d4-a716-446655440000',
          observedAt: new Date().toISOString(),
          temperature: 25.0,
          humidity: 50.0,
          windSpeed: 10.0,
          windDirection: 90,
          smoke: 0.0,
          battery: 100,
        },
      ],
    };

    const parsed = TelemetryBatchRequestSchema.safeParse(validBatch);
    expect(parsed.success).toBe(true);
  });

  it('validates default telemetry history query parameters', () => {
    const result = TelemetryHistoryQuerySchema.parse({});

    expect(result).toEqual({
      hours: 1,
      maxPoints: 1000,
    });
  });

  it('validates telemetry history query parameters', () => {
    const validQuery = TelemetryHistoryQuerySchema.parse({
      hours: 6,
      maxPoints: 500,
    });

    expect(validQuery).toEqual({
      hours: 6,
      maxPoints: 500,
    });
  });

  it('rejects telemetry history query with hours above 24', () => {
    const result = TelemetryHistoryQuerySchema.safeParse({
      hours: 25,
    });

    expect(result.success).toBe(false);
  });

  it('rejects telemetry history query with hours below 1', () => {
    const result = TelemetryHistoryQuerySchema.safeParse({
      hours: 0,
    });

    expect(result.success).toBe(false);
  });

  it('rejects telemetry history query with non-integer hours', () => {
    const result = TelemetryHistoryQuerySchema.safeParse({
      hours: 1.5,
    });

    expect(result.success).toBe(false);
  });

  it('rejects telemetry history query with maxPoints above 1000', () => {
    const result = TelemetryHistoryQuerySchema.safeParse({
      maxPoints: 1001,
    });

    expect(result.success).toBe(false);
  });

  it('validates conversion of telemetry history query parameters to numbers', () => {
    const result = TelemetryHistoryQuerySchema.parse({
      hours: '6',
      maxPoints: '500',
    });

    expect(result).toEqual({
      hours: 6,
      maxPoints: 500,
    });
  });

  it('validates telemetry history response with a single reading', () => {
    const reading = createTelemetryData('550e8400-e29b-41d4-a716-446655440000', {
      id: '550e8400-e29b-41d4-a716-446655440001',
      observedAt: '2026-07-01T12:30:00.000Z',
      createdAt: '2026-07-01T12:30:01.000Z',
    });

    const result = TelemetryHistoryResponseSchema.safeParse({
      from: '2026-07-01T12:00:00.000Z',
      to: '2026-07-01T13:00:00.000Z',
      items: [reading],
      totalReadings: 1,
      downsampled: false,
    });

    expect(result.success).toBe(true);
  });

  it('validates telemetry history response with no readings', () => {
    const result = TelemetryHistoryResponseSchema.safeParse({
      from: '2026-07-01T12:00:00.000Z',
      to: '2026-07-01T13:00:00.000Z',
      items: [],
      totalReadings: 0,
      downsampled: false,
    });

    expect(result.success).toBe(true);
  });

  it('validates downsampled telemetry history response', () => {
    const reading = createTelemetryData('550e8400-e29b-41d4-a716-446655440000', {
      id: '550e8400-e29b-41d4-a716-446655440001',
      observedAt: '2026-07-01T12:30:00.000Z',
      createdAt: '2026-07-01T12:30:01.000Z',
    });

    const result = TelemetryHistoryResponseSchema.safeParse({
      from: '2026-07-01T12:00:00.000Z',
      to: '2026-07-01T13:00:00.000Z',
      items: [reading],
      totalReadings: 100,
      downsampled: true,
    });

    expect(result.success).toBe(true);
  });

  it('rejects telemetry history response with totalReadings negative', () => {
    const reading = createTelemetryData('550e8400-e29b-41d4-a716-446655440000', {
      id: '550e8400-e29b-41d4-a716-446655440001',
      observedAt: '2026-07-01T12:30:00.000Z',
      createdAt: '2026-07-01T12:30:01.000Z',
    });

    const result = TelemetryHistoryResponseSchema.safeParse({
      from: '2026-07-01T12:00:00.000Z',
      to: '2026-07-01T13:00:00.000Z',
      items: [reading],
      totalReadings: -1,
      downsampled: false,
    });

    expect(result.success).toBe(false);
  });

  it('rejects telemetry history response with items exceeding 1000', () => {
    const readings = Array.from({ length: 1001 }, (_, i) =>
      createTelemetryData('550e8400-e29b-41d4-a716-446655440000', {
        id: `550e8400-e29b-41d4-a716-44665544${String(i).padStart(4, '0')}`,
        observedAt: `2026-07-01T12:${String(i % 60).padStart(2, '0')}:00.000Z`,
        createdAt: `2026-07-01T12:${String(i % 60).padStart(2, '0')}:01.000Z`,
      }),
    );

    const result = TelemetryHistoryResponseSchema.safeParse({
      from: '2026-07-01T12:00:00.000Z',
      to: '2026-07-01T13:00:00.000Z',
      items: readings,
      totalReadings: 1001,
      downsampled: false,
    });

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'too_big',
            path: ['items'],
          }),
        ]),
      );
    }
  });
});
