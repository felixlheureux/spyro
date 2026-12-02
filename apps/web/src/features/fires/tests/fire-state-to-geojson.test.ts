import { describe, expect, it } from 'vitest';
import { FireStateResponseSchema } from '@spyro/contracts';
import scenario from '../../../../../../data/fixtures/fire-simulation/scenario.json' with { type: 'json' };
import { toFireGeoJson } from '../fire-state-to-geojson';

describe('toFireGeoJson', () => {
  it('converts burning and burned cells while preserving their identities and geometry', () => {
    const snapshot = FireStateResponseSchema.parse(scenario.snapshots.firstBurned);

    const geoJson = toFireGeoJson(snapshot);

    expect(geoJson.type).toBe('FeatureCollection');
    expect(geoJson.features).toHaveLength(2);
    expect(geoJson.features.map(({ properties }) => [properties.cellId, properties.state])).toEqual(
      [
        ['example-grid-v1:0:0', 'burned'],
        ['example-grid-v1:1:0', 'burning'],
      ],
    );
    expect(geoJson.features[0]?.geometry).toEqual(snapshot.cells[0]?.geometry);
    expect(geoJson.features[1]?.geometry).toEqual(snapshot.cells[1]?.geometry);
  });

  it('converts an empty snapshot to an empty feature collection', () => {
    const snapshot = FireStateResponseSchema.parse(scenario.snapshots.beforeIgnition);

    expect(toFireGeoJson(snapshot)).toEqual({
      type: 'FeatureCollection',
      features: [],
    });
  });
});
