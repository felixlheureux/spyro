import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm } from '@tanstack/react-form';
import type { CurrentRegionalWeather, FireWeatherSelection } from '@spyro/contracts';
import { z } from 'zod';
import { api } from '@/api';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { CircularDirectionSlider } from './CircularDirectionSlider';

const WeatherFormSchema = z.object({
  temperatureC: z.number().min(-50).max(60),
  humidityPercent: z.number().min(0).max(100),
  windSpeedKmh: z.number().min(0).max(200),
  windDirectionDegrees: z.number().int().min(0).max(359),
});

const ranges = [
  { name: 'temperatureC', label: 'Temp.', min: -50, max: 60, unit: '°C' },
  { name: 'humidityPercent', label: 'Humidity', min: 0, max: 100, unit: '%' },
  { name: 'windSpeedKmh', label: 'Wind speed', min: 0, max: 200, unit: 'km/h' },
] as const;

function CustomRange({
  id,
  label,
  value,
  min,
  max,
  step,
  unit,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  const displayedValue = Number.isInteger(value) ? String(value) : value.toFixed(1);

  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="justify-between">
        <span>{label}</span>
        <span className="font-medium tabular-nums">
          {displayedValue} {unit}
        </span>
      </Label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        className="h-5 w-full cursor-pointer accent-primary disabled:cursor-not-allowed"
        onChange={(event) => onChange(Number(event.currentTarget.value))}
      />
      <div className="flex justify-between text-[11px] tabular-nums text-muted-foreground">
        <span>
          {min} {unit}
        </span>
        <span>
          {max} {unit}
        </span>
      </div>
    </div>
  );
}

type WeatherConfigurationProps = {
  disabled: boolean;
  canConfirm: boolean;
  onConfirm: (selection: FireWeatherSelection) => void;
  onCancel: () => void;
};

function WeatherFields({
  weather,
  disabled,
  canConfirm,
  onConfirm,
  onCancel,
}: WeatherConfigurationProps & { weather: CurrentRegionalWeather }) {
  const id = useId();
  // Freeze the opening reference so a background refresh never moves an operator's sliders.
  const [defaults] = useState(() => ({
    temperatureC: Math.max(-50, Math.min(60, Number((weather.temperature ?? 20).toFixed(1)))),
    humidityPercent: Number((weather.humidity ?? 50).toFixed(1)),
    windSpeedKmh: Math.min(200, Number((weather.windSpeed ?? 10).toFixed(1))),
    windDirectionDegrees: Math.round(weather.windDirection ?? 0) % 360,
  }));
  const [hasMissingValues] = useState(
    () =>
      weather.temperature === null ||
      weather.humidity === null ||
      weather.windSpeed === null ||
      weather.windDirection === null,
  );
  const form = useForm({
    defaultValues: defaults,
    validators: { onSubmit: WeatherFormSchema },
    onSubmit: ({ value }) => {
      if (!canConfirm || disabled) return;
      onConfirm({
        temperature: { source: 'custom', valueC: value.temperatureC },
        humidity: { source: 'custom', valuePercent: value.humidityPercent },
        wind: {
          source: 'custom',
          speedKmh: value.windSpeedKmh,
          directionDegrees: value.windDirectionDegrees,
        },
      });
    },
  });

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      {hasMissingValues && (
        <p role="status" className="text-muted-foreground">
          Some regional measurements are unavailable. Review the default values before starting.
        </p>
      )}
      <div className="grid gap-3 @min-[36rem]:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0 space-y-2">
          {ranges.map(({ name, ...range }) => (
            <form.Field key={name} name={name}>
              {(field) => (
                <CustomRange
                  {...range}
                  id={`${id}-${name}`}
                  value={field.state.value}
                  step={0.1}
                  disabled={disabled}
                  onChange={field.handleChange}
                />
              )}
            </form.Field>
          ))}
        </div>
        <form.Field name="windDirectionDegrees">
          {(field) => (
            <div className="space-y-1">
              <p className="text-center font-medium">Wind direction</p>
              <CircularDirectionSlider
                value={field.state.value}
                disabled={disabled}
                onChange={field.handleChange}
              />
            </div>
          )}
        </form.Field>
      </div>
      <div className="flex justify-end gap-1">
        <Button type="button" variant="secondary" size="xs" disabled={disabled} onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="submit"
          size="xs"
          className="bg-violet-600 text-white hover:bg-violet-600/90"
          disabled={disabled || !canConfirm}
        >
          {disabled ? 'Starting fire...' : 'Confirm ignition'}
        </Button>
      </div>
    </form>
  );
}

export function FireWeatherConfiguration(props: WeatherConfigurationProps) {
  const regional = useQuery(api.weather.current());

  return (
    <section aria-label="Weather conditions" className="space-y-2 border-t pt-2">
      <p className="font-medium">Weather conditions</p>
      {regional.data ? (
        <WeatherFields weather={regional.data} {...props} />
      ) : (
        <>
          {regional.isError ? (
            <div className="flex items-center justify-between gap-2">
              <p role="alert" className="text-destructive">
                Current regional weather could not be loaded.
              </p>
              <Button
                variant="outline"
                size="xs"
                disabled={regional.isFetching}
                onClick={() => void regional.refetch()}
              >
                Retry
              </Button>
            </div>
          ) : (
            <p role="status" className="text-muted-foreground">
              Loading current regional weather…
            </p>
          )}
          <div className="flex justify-end gap-1">
            <Button variant="secondary" size="xs" onClick={props.onCancel}>
              Cancel
            </Button>
            <Button size="xs" disabled>
              Confirm ignition
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
