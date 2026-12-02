import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ChevronUpIcon, LayersIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MONITORED_AREA } from '@/config/subsystems';
import { BASEMAPS } from './basemap';
import { SENSOR_MARKER_OUTLINE } from '@/features/sensors/sensor-state';
import { usePreferencesStore, type MapLayer } from '@/store/preferences-store';

export type SensorStateCounts = Record<
  'normal' | 'inactive' | 'info' | 'warning' | 'critical',
  number
>;

type MapLegendProps = {
  activeSensorCount: number;
  sensorCount: number;
  // Sensors per marker colour; they add up to sensorCount.
  stateCounts: SensorStateCounts;
  isSensorsLoading: boolean;
  // Fire entries only exist while a fire is displayed.
  hasFire: boolean;
  hasIgnitionCell: boolean;
};

function Swatch({ className, children }: { className: string; children: ReactNode }) {
  return (
    <li className="flex min-w-0 items-center gap-1.5">
      <span aria-hidden="true" className={`size-2.5 shrink-0 ${className}`} />
      <span className="truncate">{children}</span>
    </li>
  );
}

function LayerSection({
  layer,
  label,
  detail,
  children,
}: {
  layer: MapLayer;
  label: string;
  detail?: string;
  children?: ReactNode;
}) {
  const id = useId();
  const isVisible = usePreferencesStore((state) => state.layers[layer]);
  const setLayerVisible = usePreferencesStore((state) => state.setLayerVisible);

  return (
    <section aria-labelledby={id} className="space-y-1.5 border-t pt-2 first:border-t-0 first:pt-0">
      <div className="flex items-center gap-3">
        {/* The detail stays outside the label so the checkbox is named by the layer only. */}
        <label className="flex cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            checked={isVisible}
            onChange={(event) => setLayerVisible(layer, event.target.checked)}
            className="size-3.5 accent-primary"
          />
          <span id={id} className="font-medium tracking-wider uppercase">
            {label}
          </span>
        </label>
        {detail && (
          <span className="ml-auto truncate text-muted-foreground" title={detail}>
            {detail}
          </span>
        )}
      </div>
      {children}
    </section>
  );
}

function MapStylePicker() {
  const basemap = usePreferencesStore((state) => state.basemap);
  const setBasemap = usePreferencesStore((state) => state.setBasemap);

  return (
    <div role="group" aria-label="Map style" className="grid grid-cols-3 gap-1">
      {BASEMAPS.map((option) => (
        <Button
          key={option.value}
          size="xs"
          variant={basemap === option.value ? 'default' : 'outline'}
          aria-pressed={basemap === option.value}
          className="min-w-0"
          onClick={() => setBasemap(option.value)}
        >
          <span className="truncate">{option.label}</span>
        </Button>
      ))}
    </div>
  );
}

// The Layers panel: map style, layer toggles and each layer's key in one place.
// Collapsed state and toggles are remembered.
export function MapLegend({
  activeSensorCount,
  sensorCount,
  stateCounts,
  isSensorsLoading,
  hasFire,
  hasIgnitionCell,
}: MapLegendProps) {
  const isOpen = usePreferencesStore((state) => state.legendOpen);
  const setLegendOpen = usePreferencesStore((state) => state.setLegendOpen);
  const contentId = useId();
  // New fire entries appear while the legend is collapsed: draw attention once.
  const [needsAttention, setNeedsAttention] = useState(false);
  const hadFire = useRef(hasFire);

  useEffect(() => {
    if (hasFire && !hadFire.current && !isOpen) setNeedsAttention(true);
    hadFire.current = hasFire;
  }, [hasFire, isOpen]);

  if (!isOpen) {
    return (
      <Button
        variant="outline"
        size="sm"
        aria-expanded={false}
        aria-controls={contentId}
        data-attention={needsAttention || undefined}
        onAnimationEnd={() => setNeedsAttention(false)}
        onClick={() => {
          setNeedsAttention(false);
          setLegendOpen(true);
        }}
        className="border-border bg-card tracking-wider uppercase shadow-sm hover:bg-accent data-attention:animate-pulse data-attention:ring-2 data-attention:ring-primary dark:border-border dark:bg-card dark:hover:bg-accent"
      >
        <LayersIcon aria-hidden="true" />
        Layers
        <span aria-hidden="true" className="flex gap-0.5">
          <span className="size-1.5 rounded-full bg-emerald-600 ring-1 ring-white/80" />
          <span className="size-1.5 rounded-full bg-yellow-400" />
          <span className="size-1.5 rounded-full bg-orange-500" />
          <span className="size-1.5 rounded-full bg-red-600" />
        </span>
      </Button>
    );
  }

  return (
    <div
      id={contentId}
      role="group"
      aria-label="Map layers"
      className="w-max max-w-full space-y-2 rounded-md border bg-card p-2.5 text-xs shadow-sm"
    >
      <div className="flex items-center justify-between">
        <span className="text-[11px] tracking-wider text-muted-foreground uppercase">Layers</span>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Collapse layers"
          aria-expanded={true}
          aria-controls={contentId}
          onClick={() => setLegendOpen(false)}
        >
          <ChevronUpIcon />
        </Button>
      </div>

      <MapStylePicker />

      <LayerSection
        layer="sensors"
        label="Sensors"
        detail={
          isSensorsLoading ? 'Loading sensors...' : `${activeSensorCount}/${sensorCount} active`
        }
      >
        <ul className="grid grid-cols-[auto_auto] justify-between gap-x-4 gap-y-1">
          <Swatch className={`rounded-full ${SENSOR_MARKER_OUTLINE} bg-emerald-600`}>
            Normal ({stateCounts.normal})
          </Swatch>
          <Swatch className={`rounded-full ${SENSOR_MARKER_OUTLINE} bg-zinc-400`}>
            Inactive ({stateCounts.inactive})
          </Swatch>
          <Swatch className={`rounded-full ${SENSOR_MARKER_OUTLINE} bg-yellow-400`}>
            Info ({stateCounts.info})
          </Swatch>
          <Swatch className={`rounded-full ${SENSOR_MARKER_OUTLINE} bg-orange-500`}>
            Warning ({stateCounts.warning})
          </Swatch>
          <Swatch className={`rounded-full ${SENSOR_MARKER_OUTLINE} bg-red-600`}>
            Critical ({stateCounts.critical})
          </Swatch>
          <Swatch className="rounded-full border-2 border-primary">Selected</Swatch>
        </ul>
      </LayerSection>

      {hasFire && (
        <LayerSection layer="fire" label="Fire">
          <ul
            role="group"
            aria-label="Fire legend"
            className="grid grid-cols-[auto_auto] justify-between gap-x-4 gap-y-1"
          >
            <Swatch className="rounded-sm bg-red-500">Burning</Swatch>
            <Swatch className="rounded-sm bg-stone-600">Burned</Swatch>
            {hasIgnitionCell && (
              <Swatch className="rounded-sm border-2 border-yellow-400">Ignition cell</Swatch>
            )}
          </ul>
        </LayerSection>
      )}

      <LayerSection layer="zone" label="5×5 km Zone">
        <ul>
          <Swatch className="rounded-none border border-dashed border-foreground/70">
            Monitored area
          </Swatch>
        </ul>
        <p className="truncate text-muted-foreground" title={MONITORED_AREA.name}>
          {MONITORED_AREA.name}
        </p>
        <p className="truncate text-muted-foreground" title={MONITORED_AREA.coordinates}>
          {MONITORED_AREA.coordinates}
        </p>
      </LayerSection>
    </div>
  );
}
