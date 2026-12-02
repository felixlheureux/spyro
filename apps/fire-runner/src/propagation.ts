import type { FireWeatherSnapshot } from '@spyro/contracts';

const BASE_IGNITION_DELAY_MS = 4000;
const REFERENCE_TEMPERATURE_C = 20;
const TEMPERATURE_RANGE_C = 40;
const REFERENCE_HUMIDITY_PERCENT = 50;
const MAX_WIND_SPEED_KMH = 200;

// Calibration for the demo's rate of spread, independent of cell burn duration.
const MAX_TEMPERATURE_EFFECT = 0.15;
const MAX_HUMIDITY_EFFECT = 0.15;
const MAX_WIND_EFFECT = 0.65;

export function calculateIgnitionDelayMs(
  columnOffset: number,
  rowOffset: number,
  weather: FireWeatherSnapshot,
): number {
  const distance = Math.hypot(columnOffset, rowOffset);
  const relativeTemperature = (weather.temperature - REFERENCE_TEMPERATURE_C) / TEMPERATURE_RANGE_C;
  const temperatureFactor =
    1 + MAX_TEMPERATURE_EFFECT * Math.max(-1, Math.min(1, relativeTemperature));
  const humidityFactor =
    1 +
    MAX_HUMIDITY_EFFECT *
      ((REFERENCE_HUMIDITY_PERCENT - weather.humidity) / REFERENCE_HUMIDITY_PERCENT);

  // Columns increase eastward and rows northward. Weather gives the direction the wind comes from.
  const downwindRadians = ((weather.windDirection + 180) * Math.PI) / 180;
  const alignment =
    (columnOffset * Math.sin(downwindRadians) + rowOffset * Math.cos(downwindRadians)) / distance;
  const windStrength = Math.min(weather.windSpeed / MAX_WIND_SPEED_KMH, 1);
  const windFactor = 1 + MAX_WIND_EFFECT * windStrength * alignment;

  return Math.round(
    (BASE_IGNITION_DELAY_MS * distance) / (temperatureFactor * humidityFactor * windFactor),
  );
}
