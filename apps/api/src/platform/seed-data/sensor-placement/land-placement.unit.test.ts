import { describe, expect, it } from 'vitest';
import { generateSensorLocations, isSafeSensorLocation, pseudoRandom } from './land-placement.js';

// The seed's bounds: the whole monitored area, inset ~150 m from its edge.
const bounds = {
  minLongitude: -74.528,
  maxLongitude: -74.472,
  minLatitude: 46.1815,
  maxLatitude: 46.2185,
};

describe('sensor land placement', () => {
  it('rejects a location inside Lac Supérieur', () => {
    expect(isSafeSensorLocation([-74.48164, 46.208095])).toBe(false);
  });

  it('rejects a location on Chemin Duplessis', () => {
    expect(isSafeSensorLocation([-74.5192297, 46.1861713])).toBe(false);
  });

  it('generates 100 deterministic locations away from water and roads', () => {
    const firstFleet = generateSensorLocations(100, pseudoRandom(42), bounds);
    const secondFleet = generateSensorLocations(100, pseudoRandom(42), bounds);

    expect(firstFleet).toHaveLength(100);
    expect(firstFleet).toEqual(secondFleet);
    expect(
      firstFleet.every(
        ([longitude, latitude]) =>
          longitude >= bounds.minLongitude &&
          longitude <= bounds.maxLongitude &&
          latitude >= bounds.minLatitude &&
          latitude <= bounds.maxLatitude &&
          isSafeSensorLocation([longitude, latitude]),
      ),
    ).toBe(true);
  });

  it('spreads the fleet over the whole area instead of clustering in the centre', () => {
    const fleet = generateSensorLocations(100, pseudoRandom(42), bounds);
    const blocks = Array.from({ length: 9 }, () => 0);
    for (const [longitude, latitude] of fleet) {
      const column = Math.min(
        2,
        Math.floor(
          ((longitude - bounds.minLongitude) / (bounds.maxLongitude - bounds.minLongitude)) * 3,
        ),
      );
      const row = Math.min(
        2,
        Math.floor(
          ((latitude - bounds.minLatitude) / (bounds.maxLatitude - bounds.minLatitude)) * 3,
        ),
      );
      blocks[row * 3 + column]! += 1;
    }

    // Every ninth of the area holds sensors; none holds a crowd (11 on average).
    expect(Math.min(...blocks), `blocks ${JSON.stringify(blocks)}`).toBeGreaterThanOrEqual(5);
    expect(Math.max(...blocks), `blocks ${JSON.stringify(blocks)}`).toBeLessThanOrEqual(18);
  });

  it('fails for an invalid sensor count', () => {
    expect(() => generateSensorLocations(-1, pseudoRandom(42), bounds)).toThrow(RangeError);
  });
});
