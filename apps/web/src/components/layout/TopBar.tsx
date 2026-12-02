import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import spyroLogo from '@/assets/spyro-logo.webp';
import { MONITORED_AREA } from '@/config/subsystems';
import { CallButton } from '@/features/calls/CallButton';
import { WeatherChip } from '@/features/weather/WeatherChip';
import { SystemStatus } from './SystemStatus';
import { ThemeToggle } from './ThemeToggle';

// Re-renders only itself every second.
function Clock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(interval);
  }, []);

  return (
    <time dateTime={now.toISOString()} className="px-2 text-xs tabular-nums">
      {format(now, 'HH:mm:ss')}
    </time>
  );
}

export function TopBar() {
  return (
    <header className="pointer-events-auto flex h-10 shrink-0 items-center gap-3 rounded-md border bg-card px-3 shadow-sm">
      <div className="flex min-w-0 items-center gap-2">
        <img src={spyroLogo} alt="Spyro" className="h-5 w-auto shrink-0 select-none" />
        <span className="text-sm font-semibold tracking-wider">SPYRO</span>
        <span aria-hidden="true" className="text-border">
          │
        </span>
        <span className="truncate text-xs tracking-wider text-muted-foreground uppercase">
          {MONITORED_AREA.name} · {MONITORED_AREA.dimensions}
        </span>
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-1">
        <Clock />
        <WeatherChip />
        <SystemStatus />
        <CallButton />
        <ThemeToggle />
      </div>
    </header>
  );
}
