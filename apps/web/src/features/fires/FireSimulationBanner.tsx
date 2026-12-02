import { useEffect, useState } from 'react';
import { differenceInSeconds, parseISO } from 'date-fns';
import { Collapsible } from '@base-ui/react/collapsible';
import { ChevronUp, FlaskConical } from 'lucide-react';
import type { FireWeatherSnapshot } from '@spyro/contracts';
import { Button } from '@/components/ui/button';

export type FireSimulationStatus = 'active' | 'starting' | 'ended' | 'unavailable';

function displayWeatherSource(source: 'historical' | 'custom') {
  return source === 'historical' ? 'current' : 'custom';
}

const messages = {
  active: {
    title: 'SIMULATION IN PROGRESS',
    description: 'Simulated fire',
  },
  starting: {
    title: 'SIMULATION STARTING',
    description: 'Simulated fire — awaiting confirmation',
  },
  ended: {
    title: 'SIMULATION ENDED',
    description: 'Simulated results displayed',
  },
  unavailable: {
    title: 'SIMULATION — STATUS UNAVAILABLE',
    description: 'Simulated fire — showing the last known state',
  },
} satisfies Record<FireSimulationStatus, { title: string; description: string }>;

// Wall-clock time since ignition, refreshed every second.
function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(interval);
  }, []);

  const seconds = Math.max(0, differenceInSeconds(now, parseISO(since)));
  const minutes = Math.floor(seconds / 60);
  return (
    <span className="tabular-nums" aria-label="Elapsed time">
      {String(minutes).padStart(2, '0')}:{String(seconds % 60).padStart(2, '0')}
    </span>
  );
}

// The bottom-left anchor lets the detail panel expand upward.
export function FireSimulationBanner({
  status,
  onClear,
  actionsDisabled = false,
  animateEntry = false,
  ignitedAt,
  counts,
  weather,
}: {
  status: FireSimulationStatus;
  onClear?: () => void;
  actionsDisabled?: boolean;
  animateEntry?: boolean;
  ignitedAt?: string;
  counts?: {
    burning: number;
    burned: number;
    total: number;
    affectedPercentage: number | null;
  };
  weather?: FireWeatherSnapshot;
}) {
  const message = messages[status];
  const hasDetails = Boolean(counts || (status === 'active' && (ignitedAt || weather)));

  return (
    <Collapsible.Root
      render={<section aria-label="Simulation status" />}
      data-start-entry={animateEntry || undefined}
      className="fire-simulation-banner pointer-events-auto w-full rounded-md border border-violet-500/70 bg-card text-xs shadow-sm"
    >
      {hasDetails && (
        <Collapsible.Panel className="border-b border-violet-500/30 px-3 py-3">
          {(ignitedAt || counts) && (
            <dl className="grid grid-cols-2 gap-2 tabular-nums">
              {ignitedAt && status === 'active' && (
                <div className="col-span-full flex items-center justify-between gap-2 border-b pb-2">
                  <dt className="text-muted-foreground">ELAPSED</dt>
                  <dd>
                    <Elapsed since={ignitedAt} />
                  </dd>
                </div>
              )}
              {counts && (
                <>
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 rounded-sm border px-2 py-1">
                    <dt className="text-muted-foreground">BURNING</dt>
                    <dd className="tabular-nums">{counts.burning}</dd>
                  </div>
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 rounded-sm border px-2 py-1">
                    <dt className="text-muted-foreground">BURNED</dt>
                    <dd className="tabular-nums">{counts.burned}</dd>
                  </div>
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 rounded-sm border px-2 py-1">
                    <dt className="text-muted-foreground">TOTAL</dt>
                    <dd className="tabular-nums" aria-label="Total affected cells">
                      {counts.total}
                    </dd>
                  </div>
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 rounded-sm border px-2 py-1">
                    <dt className="text-muted-foreground">AREA</dt>
                    <dd
                      className="tabular-nums"
                      aria-label={
                        counts.affectedPercentage === null
                          ? 'Affected territory unavailable'
                          : undefined
                      }
                      title={
                        counts.affectedPercentage === null
                          ? 'Territory percentage unavailable'
                          : undefined
                      }
                    >
                      {counts.affectedPercentage === null
                        ? 'N/A'
                        : `${counts.affectedPercentage.toFixed(1)}%`}
                    </dd>
                  </div>
                </>
              )}
            </dl>
          )}
          {weather && status === 'active' && (
            <dl aria-label="Weather used in simulation" className="mt-3 grid gap-1.5 border-t pt-2">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <dt className="text-[10px] font-semibold tracking-wider text-muted-foreground">
                  TEMP
                </dt>
                <dd className="tabular-nums">
                  {weather.temperature.toFixed(1)} °C (
                  {displayWeatherSource(weather.sources.temperature)})
                </dd>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <dt className="text-[10px] font-semibold tracking-wider text-muted-foreground">
                  RH
                </dt>
                <dd className="tabular-nums">
                  {weather.humidity.toFixed(0)} % ({displayWeatherSource(weather.sources.humidity)})
                </dd>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <dt className="text-[10px] font-semibold tracking-wider text-muted-foreground">
                  WIND
                </dt>
                <dd className="tabular-nums">
                  {weather.windSpeed.toFixed(0)} km/h from {weather.windDirection.toFixed(0)}° (
                  {displayWeatherSource(weather.sources.wind)})
                </dd>
              </div>
            </dl>
          )}
        </Collapsible.Panel>
      )}
      <div className="flex items-center gap-2 px-3 py-2">
        <div role="status" className="flex min-w-0 flex-1 items-center gap-2" aria-atomic="true">
          <FlaskConical className="size-4 shrink-0 text-violet-500" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-semibold tracking-wider text-violet-600 dark:text-violet-400">
              {message.title}
            </p>
            <p className="truncate text-muted-foreground">{message.description}</p>
          </div>
        </div>
        {hasDetails && (
          <Collapsible.Trigger
            className="group rounded-sm border-border"
            render={
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Simulation details"
                title="Simulation details"
              />
            }
          >
            <ChevronUp aria-hidden="true" className="group-data-panel-open:rotate-180" />
          </Collapsible.Trigger>
        )}
        {onClear && (
          <Button variant="outline" size="sm" disabled={actionsDisabled} onClick={onClear}>
            Clear
          </Button>
        )}
      </div>
    </Collapsible.Root>
  );
}
