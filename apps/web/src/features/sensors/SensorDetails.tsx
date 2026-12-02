import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { Alert, Sensor } from '@spyro/contracts';
import { CrosshairIcon, EllipsisIcon, InfoIcon, XIcon } from 'lucide-react';
import { api } from '@/api';
import { useAppStore } from '@/store/app-store';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { SensorHistory } from './SensorHistory';
import { PinnedAlert } from '@/features/alerts/PinnedAlert';
import { alertTitle } from '@/features/alerts/alert-text';
import { SEVERITY_BG_CLASSES } from '@/features/alerts/severity';

function IconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick} />}
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function Reading({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-sm border px-2 py-1.5">
      <span className="block truncate text-[11px] tracking-wider text-muted-foreground uppercase">
        {label}
      </span>
      <span className="block truncate font-medium tabular-nums">{value}</span>
    </div>
  );
}

function SensorActionsMenu({ onDeactivate }: { onDeactivate: () => void }) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label="More sensor actions" />}
      >
        <EllipsisIcon aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-48 p-1">
        <Button
          variant="ghost"
          size="sm"
          className="w-full justify-start text-destructive hover:text-destructive"
          onClick={() => {
            setOpen(false);
            onDeactivate();
          }}
        >
          Deactivate sensor
        </Button>
      </PopoverContent>
    </Popover>
  );
}

function InactiveBanner({ sensor }: { sensor: Sensor }) {
  const activate = useMutation(api.sensors.activate());

  return (
    <div className="space-y-2 rounded-sm border border-zinc-500/40 bg-muted/50 p-2 text-xs">
      <p className="flex gap-1.5 leading-relaxed text-muted-foreground">
        <InfoIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        <span>
          Telemetry continues to be received while inactive. Its data is excluded from fire alert
          analysis.
        </span>
      </p>
      <Button
        size="sm"
        disabled={activate.isPending}
        onClick={() => activate.mutate(sensor.id)}
        className="w-full"
      >
        {activate.isPending ? 'Activating...' : 'Activate sensor'}
      </Button>
      {activate.isError && (
        <p role="alert" className="text-destructive">
          Activation failed
        </p>
      )}
    </div>
  );
}

function DeactivateSensorDialog({
  sensor,
  open,
  onOpenChange,
}: {
  sensor: Sensor;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const deactivate = useMutation(api.sensors.deactivate());

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (deactivate.isPending) return;
        if (!next) deactivate.reset();
        onOpenChange(next);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Deactivate {sensor.code}?</AlertDialogTitle>
          <AlertDialogDescription>
            Telemetry will continue to be received, but this sensor&apos;s data will be excluded
            from fire alert analysis.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {deactivate.isError && (
          <p role="alert" className="text-sm text-destructive">
            Deactivation failed
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deactivate.isPending}>Cancel</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={deactivate.isPending}
            onClick={() =>
              deactivate.mutate(sensor.id, {
                onSuccess: () => onOpenChange(false),
              })
            }
          >
            {deactivate.isPending ? 'Deactivating...' : 'Deactivate sensor'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

type SensorDetailsProps = {
  sensorId: string;
  onClose: () => void;
  // The alert opened from the Alerts tab, shown at the top.
  pinnedAlert?: Alert;
  // Chart to open first, with the alert's reference average drawn on it.
  historyFocus?: { graph: string; referenceValue: number | null };
  isPinnedAlertStale?: boolean;
};

// One details view for a sensor, used by both panel tabs.
export function SensorDetails({
  sensorId,
  onClose,
  pinnedAlert,
  historyFocus,
  isPinnedAlertStale = false,
}: SensorDetailsProps) {
  const selectedSensorId = sensorId;
  const focusSensor = useAppStore((state) => state.focusSensor);
  const setSelectedAlertId = useAppStore((state) => state.setSelectedAlertId);
  const { data: alerts = [] } = useQuery(api.alerts.list());
  const otherAlerts = alerts.filter(
    (alert) => alert.sensorId === sensorId && alert.id !== pinnedAlert?.id,
  );
  const [isConfirmingDeactivation, setIsConfirmingDeactivation] = useState(false);

  // Esc closes the details, unless something on top of them handles it first
  // (an open dialog or menu, ignition picking) or the operator is typing.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable="true"]')) return;
      if (
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [data-slot="popover-content"]',
        )
      ) {
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const {
    data: sensor,
    isLoading: isSensorLoading,
    error: sensorError,
  } = useQuery(api.sensors.detail(selectedSensorId ?? ''));

  const { data: telemetry, isLoading: isTelemetryLoading } = useQuery({
    // Inactive sensors keep reporting telemetry; only alert analysis ignores them.
    ...api.sensors.latestTelemetry(selectedSensorId ?? '', sensor !== undefined),
    refetchInterval: 1000,
  });

  const isActive = sensor?.disabledAt === null;

  return (
    <section aria-label="Sensor details" className="space-y-3">
      <header className="flex items-center gap-2">
        <h3 className="min-w-0 truncate text-sm font-semibold">
          {sensor?.code ?? 'Loading Sensor...'}
        </h3>
        {sensor && (
          <span
            className={`shrink-0 rounded-sm border px-1 text-[10px] tracking-wider uppercase ${
              isActive
                ? 'border-emerald-500/50 text-emerald-600 dark:text-emerald-400'
                : 'text-muted-foreground'
            }`}
          >
            {isActive ? 'active' : 'inactive'}
          </span>
        )}
        <div className="ml-auto flex shrink-0 items-center">
          {sensor && (
            <IconButton label="Locate on map" onClick={() => focusSensor(sensor.id)}>
              <CrosshairIcon aria-hidden="true" />
            </IconButton>
          )}
          {sensor && isActive && (
            <SensorActionsMenu onDeactivate={() => setIsConfirmingDeactivation(true)} />
          )}
          <IconButton label="Close details" onClick={onClose}>
            <XIcon aria-hidden="true" />
          </IconButton>
        </div>
      </header>

      {isSensorLoading ? (
        <p className="text-xs text-muted-foreground">Loading sensor details...</p>
      ) : sensorError ? (
        <p className="text-xs text-destructive">Failed to load sensor details</p>
      ) : sensor ? (
        <>
          {pinnedAlert && <PinnedAlert alert={pinnedAlert} isStale={isPinnedAlertStale} />}
          {!isActive && <InactiveBanner sensor={sensor} />}

          {otherAlerts.length > 0 && (
            <div>
              <h4 className="mb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                {pinnedAlert ? 'Other open alerts' : 'Open alerts'}
              </h4>
              <ul className="space-y-0.5">
                {otherAlerts.map((alert) => (
                  <li key={alert.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedAlertId(alert.id)}
                      className="flex w-full items-center gap-2 rounded-sm px-1.5 py-1 text-left text-xs hover:bg-accent"
                    >
                      <span
                        aria-hidden="true"
                        className={`size-2 shrink-0 rounded-full ${SEVERITY_BG_CLASSES[alert.severity]}`}
                      />
                      <span className="truncate">{alertTitle(alert)}</span>
                      {alert.status === 'active' && (
                        <span className="ml-auto shrink-0 text-[10px] text-red-500">New</span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <h4 className="mb-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              Latest Telemetry
            </h4>
            {isTelemetryLoading ? (
              <p className="text-xs text-muted-foreground">Fetching telemetry...</p>
            ) : telemetry && typeof telemetry.temperature === 'number' ? (
              <div className={`grid grid-cols-2 gap-1.5 text-xs ${isActive ? '' : 'opacity-60'}`}>
                <Reading label="Temperature" value={`${telemetry.temperature.toFixed(1)}°C`} />
                <Reading label="Humidity" value={`${telemetry.humidity?.toFixed(1) ?? '--'}%`} />
                <Reading
                  label="Wind Speed"
                  value={`${telemetry.windSpeed?.toFixed(1) ?? '--'} km/h`}
                />
                <Reading
                  label="Wind Direction"
                  value={`${telemetry.windDirection?.toFixed(2) ?? '--'}°`}
                />
                <Reading
                  label="Smoke (PM2.5)"
                  value={`${telemetry.smoke?.toFixed(3) ?? '--'} µg/m³`}
                />
                <Reading label="Battery" value={`${telemetry.battery ?? '--'}%`} />
              </div>
            ) : (
              <p className="text-xs text-muted-foreground italic">No telemetry recorded yet</p>
            )}
          </div>

          <div className="border-t pt-3">
            <SensorHistory
              // A new pinned alert reopens the history on its measurement.
              key={`${sensor.id}:${pinnedAlert?.id ?? ''}`}
              sensorId={sensor.id}
              sensorCode={sensor.code}
              initialGraph={historyFocus?.graph}
              referenceValue={historyFocus?.referenceValue ?? null}
            />
          </div>

          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 border-t pt-3 text-xs">
            <dt className="text-muted-foreground">ID</dt>
            <dd className="truncate" title={sensor.id}>
              {sensor.id}
            </dd>
            <dt className="text-muted-foreground">Location</dt>
            <dd className="truncate">
              [{sensor.location.coordinates[0].toFixed(4)},{' '}
              {sensor.location.coordinates[1].toFixed(4)}]
            </dd>
          </dl>

          <DeactivateSensorDialog
            sensor={sensor}
            open={isConfirmingDeactivation}
            onOpenChange={setIsConfirmingDeactivation}
          />
        </>
      ) : null}
    </section>
  );
}
