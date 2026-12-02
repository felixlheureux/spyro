import { describe, expect, it } from 'vitest';
import { addTelemetryGaps } from '../telemetry-gaps';

describe('addTelemetryGaps', () => {
  it('inserts a gap between distant groups of points', () => {
    const points = [
      {
        timestamp: Date.parse('2026-10-29T03:47:00.000Z'),
        average: 20,
      },
      {
        timestamp: Date.parse('2026-10-29T03:48:00.000Z'),
        average: 22,
      },
      {
        timestamp: Date.parse('2026-10-29T11:56:00.000Z'),
        average: 24,
      },
      {
        timestamp: Date.parse('2026-10-29T11:57:00.000Z'),
        average: 26,
      },
    ];

    const result = addTelemetryGaps(points);

    expect(result).toEqual([
      points[0],
      points[1],
      {
        timestamp: Date.parse('2026-10-29T03:53:00.000Z'),
        average: null,
      },
      points[2],
      points[3],
    ]);
  });

  it('keeps points connected when they are exactly five minutes apart', () => {
    const points = [
      {
        timestamp: Date.parse('2026-10-29T12:00:00.000Z'),
        average: 20,
      },
      {
        timestamp: Date.parse('2026-10-29T12:05:00.000Z'),
        average: 24,
      },
    ];

    const result = addTelemetryGaps(points);

    expect(result).toEqual(points);
  });

  it('inserts a gap when points are more than five minutes apart', () => {
    const points = [
      {
        timestamp: Date.parse('2026-10-29T12:00:00.000Z'),
        average: 20,
      },
      {
        timestamp: Date.parse('2026-10-29T12:05:01.000Z'),
        average: 24,
      },
    ];

    const result = addTelemetryGaps(points);

    expect(result).toEqual([
      points[0],
      {
        timestamp: Date.parse('2026-10-29T12:05:00.000Z'),
        average: null,
      },
      points[1],
    ]);
  });
});
