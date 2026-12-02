import { useQuery } from '@tanstack/react-query';
import { ChevronDownIcon } from 'lucide-react';
import { api } from '@/api';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { SUBSYSTEM_INFO } from '@/config/subsystems';
import { usePreferencesStore } from '@/store/preferences-store';

type Status = 'checking' | 'operational' | 'degraded';

const DOT_CLASSES: Record<Status, string> = {
  checking: 'bg-amber-400',
  operational: 'bg-emerald-500',
  degraded: 'bg-red-600',
};

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right">{value}</span>
    </div>
  );
}

export function SystemStatus() {
  const { data: health, isLoading: isHealthLoading } = useQuery(api.health.get());
  const { data: ready, isLoading: isReadyLoading } = useQuery(api.health.ready());
  const resetPreferences = usePreferencesStore((state) => state.resetPreferences);

  const isApiUp = health?.status === 'ok';
  const isDatabaseUp = ready?.status === 'ready';
  const status: Status =
    isHealthLoading || isReadyLoading
      ? 'checking'
      : isApiUp && isDatabaseUp
        ? 'operational'
        : 'degraded';
  // Always a word, never a bare dot: the chip says what it is and that it opens system info.
  const label =
    status === 'checking'
      ? 'CHECKING'
      : status === 'operational'
        ? 'ONLINE'
        : !isApiUp
          ? 'API OFFLINE'
          : 'DB DISCONNECTED';

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant={status === 'degraded' ? 'destructive' : 'ghost'}
            size="sm"
            aria-label={`System status: ${status}`}
            className="gap-1.5 tracking-wider"
          />
        }
      >
        <span aria-hidden="true" className={`size-2 rounded-full ${DOT_CLASSES[status]}`} />
        <span className="text-[11px]">{label}</span>
        <ChevronDownIcon aria-hidden="true" className="size-3 text-muted-foreground" />
      </PopoverTrigger>

      <PopoverContent align="end" className="w-80 gap-3">
        <div>
          <PopoverTitle>System</PopoverTitle>
          <p className="text-xs font-medium">Spyro — Monitoring Platform</p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Realtime IoT Fleet & Fire Progression Monitoring (Mont-Tremblant 5×5 km)
          </p>
        </div>

        <section aria-label="Services" className="space-y-1">
          <Row label="API" value={isHealthLoading ? 'Checking...' : health?.status || 'Offline'} />
          <Row
            label="Database"
            value={isReadyLoading ? 'Checking...' : ready?.database || 'Disconnected'}
          />
        </section>

        <section aria-label="Subsystems" className="space-y-1 border-t pt-3 text-xs">
          {SUBSYSTEM_INFO.map((subsystem) => (
            <Row key={subsystem.name} label={subsystem.name} value={subsystem.badge} />
          ))}
          <Row label="Map rendering" value="MapLibre GL" />
        </section>

        <div className="border-t pt-3">
          <Button variant="outline" size="sm" onClick={resetPreferences}>
            Reset layout preferences
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
