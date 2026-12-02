import { interpolateWeather, loadWeatherBaseline } from '@spyro/weather';
import type { CurrentRegionalWeather } from '@spyro/contracts';

// Load and validate the regional historical profile once for the API process.
const baseline = await loadWeatherBaseline();

export function getRegionalWeatherAt(instant = new Date()): CurrentRegionalWeather {
  const weather = interpolateWeather(baseline, instant);

  return {
    observedAt: instant.toISOString(),
    temperature: weather.temperature,
    humidity: weather.humidity,
    windSpeed: weather.windSpeed,
    windDirection: weather.windDirection,
  };
}
