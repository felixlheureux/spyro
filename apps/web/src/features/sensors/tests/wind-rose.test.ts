import { describe, expect, it } from 'vitest';
import { buildWindRoseData } from '../wind-rose';

describe('buildWindRoseData', () => {
  it('returns zero frequencies when there are no readings', () => {
    const result = buildWindRoseData([]);

    expect(result.sectors.map((sector) => sector.direction)).toEqual([
      'N',
      'NE',
      'E',
      'SE',
      'S',
      'SW',
      'W',
      'NW',
    ]);
    expect(result.sectors.every((sector) => sector.count === 0 && sector.percentage === 0)).toBe(
      true,
    );
    expect(result.directionalCount).toBe(0);
    expect(result.calmCount).toBe(0);
  });

  it('groups directions close to north in the same sector', () => {
    const readings = [
      { windDirection: 359, windSpeed: 10 },
      { windDirection: 1, windSpeed: 10 },
      { windDirection: 0, windSpeed: 10 },
      { windDirection: 360, windSpeed: 10 },
    ];

    const result = buildWindRoseData(readings);

    expect(result.sectors.find((sector) => sector.direction === 'N')).toEqual({
      direction: 'N',
      count: 4,
      percentage: 100,
    });
    expect(result.directionalCount).toBe(4);
  });

  it('calculates the frequency of each observed direction', () => {
    const readings = [
      { windDirection: 0, windSpeed: 10 },
      { windDirection: 10, windSpeed: 10 },
      { windDirection: 90, windSpeed: 10 },
      { windDirection: 180, windSpeed: 10 },
    ];

    const result = buildWindRoseData(readings);

    expect(result.sectors.map((sector) => sector.count)).toEqual([2, 0, 1, 0, 1, 0, 0, 0]);
    expect(result.sectors.map((sector) => sector.percentage)).toEqual([50, 0, 25, 0, 25, 0, 0, 0]);
    expect(result.directionalCount).toBe(4);
    expect(result.calmCount).toBe(0);
  });

  it('assigns readings to the correct sectors at the boundaries', () => {
    const readings = [
      { windDirection: 22.499, windSpeed: 10 },
      { windDirection: 22.5, windSpeed: 10 },
      { windDirection: 337.499, windSpeed: 10 },
      { windDirection: 337.5, windSpeed: 10 },
    ];

    const result = buildWindRoseData(readings);

    expect(result.sectors.map((sector) => sector.count)).toEqual([2, 1, 0, 0, 0, 0, 0, 1]);
  });

  it('excludes calm wind readings from direction frequencies', () => {
    const readings = [
      { windDirection: 0, windSpeed: 0 },
      { windDirection: 90, windSpeed: 10 },
    ];

    const result = buildWindRoseData(readings);

    expect(result.sectors.find((sector) => sector.direction === 'E')).toEqual({
      direction: 'E',
      count: 1,
      percentage: 100,
    });
    expect(result.directionalCount).toBe(1);
    expect(result.calmCount).toBe(1);
  });

  it('returns zero frequencies when all readings indicate calm wind', () => {
    const readings = [
      { windDirection: 0, windSpeed: 0 },
      { windDirection: 180, windSpeed: 0 },
    ];

    const result = buildWindRoseData(readings);

    expect(result.sectors).toHaveLength(8);
    expect(result.sectors.every((sector) => sector.count === 0 && sector.percentage === 0)).toBe(
      true,
    );
    expect(result.directionalCount).toBe(0);
    expect(result.calmCount).toBe(2);
  });

  it('excludes readings with a missing wind direction', () => {
    const readings = [
      { windDirection: null, windSpeed: 10 },
      { windDirection: 90, windSpeed: 10 },
    ];

    const result = buildWindRoseData(readings);

    expect(result.sectors.find((sector) => sector.direction === 'N')?.count).toBe(0);
    expect(result.sectors.find((sector) => sector.direction === 'E')).toEqual({
      direction: 'E',
      count: 1,
      percentage: 100,
    });
    expect(result.directionalCount).toBe(1);
    expect(result.calmCount).toBe(0);
  });

  it('excludes readings with a missing wind speed', () => {
    const readings = [
      { windDirection: 0, windSpeed: null },
      { windDirection: 90, windSpeed: 10 },
    ];

    const result = buildWindRoseData(readings);

    expect(result.sectors.find((sector) => sector.direction === 'E')).toEqual({
      direction: 'E',
      count: 1,
      percentage: 100,
    });
    expect(result.directionalCount).toBe(1);
    expect(result.calmCount).toBe(0);
  });

  it('counts zero wind speed as calm when the direction is missing', () => {
    const readings = [
      { windDirection: null, windSpeed: 0 },
      { windDirection: 0, windSpeed: 10 },
    ];

    const result = buildWindRoseData(readings);

    expect(result.sectors.find((sector) => sector.direction === 'N')).toEqual({
      direction: 'N',
      count: 1,
      percentage: 100,
    });
    expect(result.directionalCount).toBe(1);
    expect(result.calmCount).toBe(1);
  });

  it('returns zero frequencies when all wind observations are incomplete', () => {
    const readings = [
      { windDirection: null, windSpeed: null },
      { windDirection: null, windSpeed: 10 },
      { windDirection: 90, windSpeed: null },
    ];

    const result = buildWindRoseData(readings);

    expect(result.sectors).toHaveLength(8);
    expect(result.sectors.every((sector) => sector.count === 0 && sector.percentage === 0)).toBe(
      true,
    );
    expect(result.directionalCount).toBe(0);
    expect(result.calmCount).toBe(0);
  });
});
