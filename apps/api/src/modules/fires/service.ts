import {
  FireCurrentResponseSchema,
  FireStartRequestSchema,
  FireStartResponseSchema,
  FireStopResponseSchema,
  type CurrentRegionalWeather,
  type FireWeatherSelection,
  type FireWeatherSnapshot,
} from '@spyro/contracts';
import { AppError } from '../../platform/errors/index.js';
import { loadConfig } from '../../platform/config/index.js';
import { getRegionalWeatherAt } from '../weather/service.js';
import { findIgnitionCells } from './database.js';
import { loadFireGridConfiguration } from './grid.js';

const HISTORICAL_FIRE_WEATHER_SELECTION: FireWeatherSelection = {
  temperature: { source: 'historical' },
  humidity: { source: 'historical' },
  wind: { source: 'historical' },
};

export function resolveFireWeatherSnapshot(
  selection: FireWeatherSelection,
  regionalWeather: CurrentRegionalWeather,
): FireWeatherSnapshot {
  const temperature =
    selection.temperature.source === 'custom'
      ? selection.temperature.valueC
      : regionalWeather.temperature;
  const humidity =
    selection.humidity.source === 'custom'
      ? selection.humidity.valuePercent
      : regionalWeather.humidity;
  const windSpeed =
    selection.wind.source === 'custom' ? selection.wind.speedKmh : regionalWeather.windSpeed;
  const windDirection =
    selection.wind.source === 'custom'
      ? selection.wind.directionDegrees
      : regionalWeather.windDirection;

  const unavailable: string[] = [];
  if (temperature === null) unavailable.push('temperature');
  if (humidity === null) unavailable.push('humidity');
  if (windSpeed === null) unavailable.push('wind speed');
  if (windDirection === null) unavailable.push('wind direction');
  if (temperature === null || humidity === null || windSpeed === null || windDirection === null) {
    throw new AppError(
      'FIRE_WEATHER_UNAVAILABLE',
      422,
      `Historical weather is unavailable for ${unavailable.join(', ')}. Enter custom values for those measurements.`,
      { unavailable },
    );
  }

  return {
    observedAt: regionalWeather.observedAt,
    temperature,
    humidity,
    windSpeed,
    windDirection,
    sources: {
      temperature: selection.temperature.source,
      humidity: selection.humidity.source,
      wind: selection.wind.source,
    },
  };
}

export function validateFireWeatherSnapshot(snapshot: FireWeatherSnapshot): FireWeatherSnapshot {
  const selection: FireWeatherSelection = {
    temperature:
      snapshot.sources.temperature === 'historical'
        ? { source: 'historical' }
        : { source: 'custom', valueC: snapshot.temperature },
    humidity:
      snapshot.sources.humidity === 'historical'
        ? { source: 'historical' }
        : { source: 'custom', valuePercent: snapshot.humidity },
    wind:
      snapshot.sources.wind === 'historical'
        ? { source: 'historical' }
        : {
            source: 'custom',
            speedKmh: snapshot.windSpeed,
            directionDegrees: snapshot.windDirection,
          },
  };
  const resolved = resolveFireWeatherSnapshot(
    selection,
    getRegionalWeatherAt(new Date(snapshot.observedAt)),
  );
  const mismatchedMeasurements: string[] = [];

  if (snapshot.temperature !== resolved.temperature) mismatchedMeasurements.push('temperature');
  if (snapshot.humidity !== resolved.humidity) mismatchedMeasurements.push('humidity');
  if (snapshot.windSpeed !== resolved.windSpeed) mismatchedMeasurements.push('wind speed');
  if (snapshot.windDirection !== resolved.windDirection) {
    mismatchedMeasurements.push('wind direction');
  }

  if (mismatchedMeasurements.length > 0) {
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      'Weather preview does not match the selected historical values at its timestamp.',
      { mismatchedMeasurements },
    );
  }

  return snapshot;
}

export async function stopFire(simulationId: string, requestId: string) {
  const config = loadConfig();
  let response: Response;
  try {
    response = await fetch(
      `${config.fireRunnerBaseUrl.replace(/\/$/, '')}/fires/${simulationId}/stop`,
      {
        method: 'POST',
        headers: { 'x-request-id': requestId },
        signal: AbortSignal.timeout(8000),
      },
    );
  } catch {
    throw new AppError('INTERNAL_ERROR', 503, 'Fire runner unavailable; stop is unconfirmed.');
  }
  if (response.status === 404) {
    throw new AppError('SIMULATION_NOT_FOUND', 404, 'Simulation not found.');
  }
  if (response.status !== 200) {
    throw new AppError('INTERNAL_ERROR', 503, 'Fire runner could not confirm the stop.');
  }
  try {
    const result = FireStopResponseSchema.parse(await response.json());
    if (result.simulationId !== simulationId) throw new Error('Runner returned another simulation');
    return result;
  } catch {
    throw new AppError('INTERNAL_ERROR', 503, 'Invalid runner confirmation; stop is unconfirmed.');
  }
}

export async function getCurrentFire(requestId: string) {
  const config = loadConfig();
  try {
    const response = await fetch(`${config.fireRunnerBaseUrl.replace(/\/$/, '')}/fires/current`, {
      headers: { 'x-request-id': requestId },
      signal: AbortSignal.timeout(5000),
    });
    if (response.status !== 200) throw new Error('Unexpected fire runner status');
    return FireCurrentResponseSchema.parse(await response.json());
  } catch {
    throw new AppError('INTERNAL_ERROR', 503, 'Current fire could not be confirmed.');
  }
}

export async function resolveFireIgnition(input: unknown): Promise<string> {
  const { ignitionPoint } = FireStartRequestSchema.parse(input);
  const config = await loadFireGridConfiguration();
  const cells = await findIgnitionCells(config.gridId, ignitionPoint);

  if (cells.length !== 1 || cells[0].isWater) {
    throw new AppError(
      'INVALID_IGNITION_LOCATION',
      422,
      'Choose a point inside the monitored area covered by exactly one land cell.',
    );
  }

  return cells[0].cellId;
}

export async function startFire(input: unknown, requestId: string) {
  const {
    ignitionPoint,
    weather: requestedWeather,
    weatherSelection,
  } = FireStartRequestSchema.parse(input);
  const cellId = await resolveFireIgnition({ ignitionPoint });
  const weather = weatherSelection
    ? resolveFireWeatherSnapshot(weatherSelection, getRegionalWeatherAt())
    : requestedWeather
      ? validateFireWeatherSnapshot(requestedWeather)
      : resolveFireWeatherSnapshot(HISTORICAL_FIRE_WEATHER_SELECTION, getRegionalWeatherAt());
  const config = loadConfig();
  let response: Response;
  try {
    response = await fetch(`${config.fireRunnerBaseUrl.replace(/\/$/, '')}/fires`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-request-id': requestId },
      body: JSON.stringify({ cellId, weather }),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new AppError('INTERNAL_ERROR', 503, 'Fire runner unavailable; start is unconfirmed.');
  }
  if (response.status === 409) {
    throw new AppError('CONFLICT', 409, 'A fire is already active or awaiting persistence.');
  }
  if (response.status === 422) {
    throw new AppError('INVALID_IGNITION_LOCATION', 422, 'Cell is unavailable in the runner grid.');
  }
  if (response.status !== 201) {
    throw new AppError('INTERNAL_ERROR', 503, 'Fire runner could not confirm the start.');
  }
  try {
    const result = FireStartResponseSchema.parse(await response.json());
    if (
      result.ignitionCellId !== cellId ||
      result.weather.observedAt !== weather.observedAt ||
      result.weather.temperature !== weather.temperature ||
      result.weather.humidity !== weather.humidity ||
      result.weather.windSpeed !== weather.windSpeed ||
      result.weather.windDirection !== weather.windDirection ||
      result.weather.sources.temperature !== weather.sources.temperature ||
      result.weather.sources.humidity !== weather.sources.humidity ||
      result.weather.sources.wind !== weather.sources.wind
    ) {
      throw new Error('Runner returned another ignition cell or weather snapshot');
    }
    return result;
  } catch {
    throw new AppError('INTERNAL_ERROR', 503, 'Invalid runner confirmation; start is unconfirmed.');
  }
}
