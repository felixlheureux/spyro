import { useQuery } from '@tanstack/react-query';
import { format, parseISO } from 'date-fns';
import { ArrowUpIcon, CloudOffIcon } from 'lucide-react';
import type { CurrentRegionalWeather } from '@spyro/contracts';
import { api } from '@/api';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';

function formatMeasurement(value: number | null, unit: string): string {
  return value === null ? 'Unavailable' : `${value.toFixed(1)}${unit}`;
}

function formatWindDirection(weather: CurrentRegionalWeather): string {
  if (weather.windSpeed === 0) return 'Calm';
  if (weather.windDirection === null) return 'Unavailable';
  return `From ${weather.windDirection.toFixed(0)}°`;
}

// Wind direction says where the wind comes from; the arrow shows where it blows.
function WindArrow({ from }: { from: number }) {
  return (
    <ArrowUpIcon
      aria-hidden="true"
      className="size-3.5"
      style={{ transform: `rotate(${from + 180}deg)` }}
    />
  );
}

function WeatherSummary({ weather }: { weather: CurrentRegionalWeather }) {
  const isCalm = weather.windSpeed === 0;

  return (
    <>
      <span>{weather.temperature === null ? '—' : `${weather.temperature.toFixed(1)}°C`}</span>
      <span className="text-muted-foreground">RH</span>
      <span>{weather.humidity === null ? '—' : `${weather.humidity.toFixed(0)}%`}</span>
      {isCalm ? (
        <span className="text-muted-foreground">CALM</span>
      ) : (
        <span className="inline-flex items-center gap-0.5">
          {weather.windDirection !== null && <WindArrow from={weather.windDirection} />}
          {weather.windSpeed === null ? '—' : weather.windSpeed.toFixed(0)}
          <span className="text-muted-foreground">km/h</span>
        </span>
      )}
    </>
  );
}

function Measurement({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-sm border p-2">
      <span className="block text-[11px] tracking-wider text-muted-foreground uppercase">
        {label}
      </span>
      <span className="font-medium tabular-nums">{value}</span>
    </div>
  );
}

export function WeatherChip() {
  const { data: weather, isLoading, error, refetch, isFetching } = useQuery(api.weather.current());

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            aria-label="Current regional weather"
            className="gap-1.5 tabular-nums"
          />
        }
      >
        {weather ? (
          <WeatherSummary weather={weather} />
        ) : error ? (
          <CloudOffIcon aria-hidden="true" className="text-destructive" />
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </PopoverTrigger>

      <PopoverContent align="end" className="w-80">
        <PopoverTitle className="text-xs tracking-wider uppercase">
          Current regional weather
        </PopoverTitle>
        {isLoading ? (
          <p className="text-muted-foreground">Loading current weather...</p>
        ) : error ? (
          <div role="alert" className="space-y-3">
            <p className="text-destructive">Failed to load current weather.</p>
            <Button variant="outline" size="sm" disabled={isFetching} onClick={() => refetch()}>
              Retry
            </Button>
          </div>
        ) : weather ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Measurement
                label="Temperature"
                value={formatMeasurement(weather.temperature, '°C')}
              />
              <Measurement label="Humidity" value={formatMeasurement(weather.humidity, '%')} />
              <Measurement
                label="Wind Speed"
                value={formatMeasurement(weather.windSpeed, ' km/h')}
              />
              <Measurement label="Wind Direction" value={formatWindDirection(weather)} />
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Updated at {format(parseISO(weather.observedAt), 'HH:mm:ss')} · Replayed from
              historical observations
            </p>
          </>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
