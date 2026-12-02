import type { FireCell, FireWeatherSnapshot } from '@spyro/contracts';

export const weatherSnapshot: FireWeatherSnapshot = {
  observedAt: '2026-11-11T12:00:00.000Z',
  temperature: 20,
  humidity: 50,
  windSpeed: 0,
  windDirection: 270,
  sources: {
    temperature: 'historical',
    humidity: 'historical',
    wind: 'historical',
  },
};

export const landCell: FireCell = {
  cellId: 'land',
  column: 0,
  row: 0,
  isWater: false,
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [-74.5, 46.1],
        [-74.4, 46.1],
        [-74.4, 46.2],
        [-74.5, 46.1],
      ],
    ],
  },
};
export const waterCell: FireCell = { ...landCell, cellId: 'water', column: 1, isWater: true };
