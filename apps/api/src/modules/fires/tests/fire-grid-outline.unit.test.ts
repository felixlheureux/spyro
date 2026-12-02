import { describe, expect, it } from 'vitest';
import { FireGridOutlineResponseSchema, type FireGridOutlineResponse } from '@spyro/contracts';

const ring: [number, number][] = [
  [-74.5, 46.2],
  [-74.499, 46.2],
  [-74.499, 46.201],
  [-74.5, 46.2],
];
const outline: FireGridOutlineResponse = {
  geometry: { type: 'MultiLineString', coordinates: [ring] },
};

describe('Fire grid outline contract', () => {
  it('accepts one or several closed exterior rings', () => {
    expect(FireGridOutlineResponseSchema.parse(outline)).toEqual(outline);
    expect(
      FireGridOutlineResponseSchema.parse({
        geometry: { type: 'MultiLineString', coordinates: [ring, ring] },
      }).geometry?.coordinates,
    ).toHaveLength(2);
  });

  it('represents an absent grid explicitly', () => {
    expect(FireGridOutlineResponseSchema.parse({ geometry: null })).toEqual({ geometry: null });
    expect(FireGridOutlineResponseSchema.safeParse({}).success).toBe(false);
  });

  it.each([
    { type: 'Polygon', coordinates: [ring] },
    { type: 'MultiLineString', coordinates: [] },
    { type: 'MultiLineString', coordinates: [ring.slice(0, -1)] },
    { type: 'MultiLineString', coordinates: [[ring[0], ring[1], ring[0]]] },
    {
      type: 'MultiLineString',
      coordinates: [
        [
          [181, 46],
          [-74, 46],
          [-74, 47],
          [181, 46],
        ],
      ],
    },
    {
      type: 'MultiLineString',
      coordinates: [
        [
          [-74, 91],
          [-74, 46],
          [-75, 46],
          [-74, 91],
        ],
      ],
    },
  ])('rejects an invalid outline: %j', (geometry) => {
    expect(FireGridOutlineResponseSchema.safeParse({ geometry }).success).toBe(false);
  });
});
