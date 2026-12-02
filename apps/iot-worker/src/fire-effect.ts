import type { SensorFireExposure } from '@spyro/contracts';
import type { WeatherObservation } from '@spyro/weather';

// The historical baseline has no smoke; a fire adds some.
type Environment = Omit<WeatherObservation, 'observedAt' | 'smoke'> & { smoke: number };
export type FireExposure = Pick<SensorFireExposure, 'distanceMetres' | 'weightedBurningCells'>;

// Plausible demo constants, not a fire-behaviour prediction. Air temperature near a
// fire front decays exponentially with distance (Sullivan et al., CSIRO, WF09021), so
// heat comes from the nearest burning cell only.
export const FIRE_HEAT = { peakRise: 500, halfDistanceMetres: 5 };
// Smoke adds up from every burning cell (dispersion computed by the API): one cell is
// noticed a few hundred metres away, a large front reaches thousands of µg/m³.
export const SMOKE_PER_BURNING_CELL = 500;

// Magnus formula, saturation vapour pressure in hPa.
const saturationVapourPressure = (celsius: number) =>
  6.112 * Math.exp((17.62 * celsius) / (243.12 + celsius));

/** Environment observed by a sensor exposed to the current burning cells. */
export function exposeToFire(environment: Environment, exposure: FireExposure): Environment {
  const temperature =
    environment.temperature +
    FIRE_HEAT.peakRise * 0.5 ** (exposure.distanceMetres / FIRE_HEAT.halfDistanceMetres);
  // Heating keeps the air's water content, so relative humidity drops on its own.
  const humidity =
    (environment.humidity * saturationVapourPressure(environment.temperature)) /
    saturationVapourPressure(temperature);

  return {
    ...environment,
    temperature,
    humidity,
    smoke: environment.smoke + SMOKE_PER_BURNING_CELL * exposure.weightedBurningCells,
  };
}
