import type { FireStateCell, FireStateResponse } from '@spyro/contracts';

type FireStateFeature = {
  type: 'Feature';
  properties: Pick<FireStateCell, 'cellId' | 'state'>;
  geometry: FireStateCell['geometry'];
};

export type FireStateGeoJson = {
  type: 'FeatureCollection';
  features: FireStateFeature[];
};

export const EMPTY_FIRE_GEOJSON: FireStateGeoJson = {
  type: 'FeatureCollection',
  features: [],
};

export function toFireGeoJson(snapshot: FireStateResponse): FireStateGeoJson {
  return {
    type: 'FeatureCollection',
    features: snapshot.cells.map(({ cellId, geometry, state }) => ({
      type: 'Feature',
      properties: { cellId, state },
      geometry,
    })),
  };
}
