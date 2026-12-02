import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { addHours, getMilliseconds, isEqual, isValid, parseISO } from 'date-fns';

const quebecTime = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Toronto',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function localParts(instant: Date) {
  const parts = quebecTime.formatToParts(instant);
  const part = (name: Intl.DateTimeFormatPartTypes) =>
    parts.find(({ type }) => type === name)!.value;
  return {
    date: `${part('year')}-${part('month')}-${part('day')}`,
    hour: Number(part('hour')),
    minute: Number(part('minute')),
    second: Number(part('second')),
  };
}

const WeatherObservationSchema = z.object({
  observedAt: z.iso.datetime(),
  temperature: z.number(),
  humidity: z.number().min(0).max(100),
  windSpeed: z.number().min(0),
  windDirection: z.number().min(0).max(360),
  smoke: z.literal(0),
});

export const WeatherBaselineSchema = z
  .object({
    date: z.iso.date(),
    timeZone: z.literal('America/Toronto'),
    observations: z.array(WeatherObservationSchema).length(25),
  })
  .superRefine((baseline, context) => {
    const first = baseline.observations[0];
    if (!first) return;
    const start = parseISO(first.observedAt);
    if (!isValid(start)) return;
    const local = localParts(start);
    if (
      local.date !== baseline.date ||
      local.hour !== 0 ||
      local.minute !== 0 ||
      local.second !== 0 ||
      getMilliseconds(start) !== 0
    ) {
      context.addIssue({ code: 'custom', message: 'Weather must start at Quebec midnight' });
    }
    baseline.observations.forEach((observation, index) => {
      const instant = parseISO(observation.observedAt);
      if (!isValid(instant)) return;
      if (!isEqual(instant, addHours(start, index)) || localParts(instant).hour !== index % 24) {
        context.addIssue({
          code: 'custom',
          path: ['observations', index, 'observedAt'],
          message: 'Expected consecutive hourly observations covering one 24-hour local day',
        });
      }
    });
  });
export type WeatherBaseline = z.infer<typeof WeatherBaselineSchema>;
export type WeatherObservation = z.infer<typeof WeatherObservationSchema>;

function normalizeDegrees(value: number): number {
  return ((value % 360) + 360) % 360;
}

export function interpolateWeather(
  baseline: WeatherBaseline,
  instant: Date,
): Omit<WeatherObservation, 'observedAt'> {
  const { hour, minute, second } = localParts(instant);
  const current = baseline.observations[hour];
  const next = baseline.observations[hour + 1];
  const fraction = (minute * 60 + second + getMilliseconds(instant) / 1000) / 3600;
  const interpolate = (from: number, to: number) => from + (to - from) * fraction;
  const angleDelta = ((next.windDirection - current.windDirection + 540) % 360) - 180;
  return {
    temperature: interpolate(current.temperature, next.temperature),
    humidity: interpolate(current.humidity, next.humidity),
    windSpeed: interpolate(current.windSpeed, next.windSpeed),
    windDirection: normalizeDegrees(current.windDirection + angleDelta * fraction),
    smoke: current.smoke,
  };
}

export async function loadWeatherBaseline(): Promise<WeatherBaseline> {
  const json = await readFile(
    new URL('../data/mont-tremblant-2026-09-01.json', import.meta.url),
    'utf8',
  );
  return WeatherBaselineSchema.parse(JSON.parse(json));
}
