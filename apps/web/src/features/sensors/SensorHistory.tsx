import { useState } from 'react';
import { Maximize2Icon } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api';
import { HISTORY_PERIODS, usePreferencesStore } from '@/store/preferences-store';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { TelemetryGraph } from './TelemetryGraph';
import { telemetryGraphs } from './telemetry-graphs';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { SensorHistoryInfo } from './SensorHistoryInfo';
import { WindRose } from './WindRose';

type SensorHistoryProps = {
  sensorId: string;
  sensorCode: string;
  initialGraph?: string;
  // Dashed line on the initial chart, e.g. an alert's reference average.
  referenceValue?: number | null;
};

export function SensorHistory({
  sensorId,
  sensorCode,
  initialGraph = 'temperature',
  referenceValue = null,
}: SensorHistoryProps) {
  // The period is a remembered preference, shared by every sensor.
  const hours = usePreferencesStore((state) => state.historyHours);
  const setHours = usePreferencesStore((state) => state.setHistoryHours);
  const [selectedGraph, setSelectedGraph] = useState(initialGraph);
  const [isExpanded, setIsExpanded] = useState(false);
  const visibleGraphs = telemetryGraphs.filter((graph) => graph.visible);

  const {
    data: history,
    isPending,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    ...api.sensors.telemetryHistory(sensorId, hours),
    enabled: Boolean(sensorId),
    refetchInterval: 1000,
  });

  // The same tabs and charts, compact in the panel or large in the expanded view.
  const renderCharts = (size: 'compact' | 'large') =>
    history ? (
      <Tabs
        value={selectedGraph}
        onValueChange={(value) => {
          if (typeof value === 'string') {
            setSelectedGraph(value);
          }
        }}
        className="w-full min-w-0 gap-2"
      >
        {/* One row of short labels; the full name is the accessible name and tooltip. */}
        <TabsList
          aria-label="Measurement"
          className="grid w-full grid-cols-6 gap-0.5 group-data-horizontal/tabs:h-auto"
        >
          {visibleGraphs.map((graph) => (
            <TabsTrigger
              key={graph.key}
              value={graph.key}
              aria-label={graph.label}
              title={graph.label}
              className="h-6 w-full min-w-0 px-0.5 text-[10px] tracking-wider"
            >
              <span className="truncate">{graph.shortLabel}</span>
            </TabsTrigger>
          ))}
          <TabsTrigger
            value="windDirection"
            aria-label="Wind Direction"
            title="Wind Direction"
            className="h-6 w-full min-w-0 px-0.5 text-[10px] tracking-wider"
          >
            <span className="truncate">DIR</span>
          </TabsTrigger>
        </TabsList>

        {visibleGraphs.map((graph) => (
          <TabsContent key={graph.key} value={graph.key} className="min-w-0">
            <TelemetryGraph
              history={history}
              graph={graph}
              referenceValue={graph.key === initialGraph ? referenceValue : null}
              size={size}
            />
          </TabsContent>
        ))}
        <TabsContent value="windDirection" className="min-w-0">
          <WindRose history={history} size={size} />
        </TabsContent>
      </Tabs>
    ) : null;

  return (
    <section aria-label={`Telemetry History — ${sensorCode}`} className="space-y-2">
      <div className="flex items-center gap-2">
        <h4 className="min-w-0 truncate text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          History
        </h4>

        <fieldset className="ml-auto flex shrink-0 items-center">
          <legend className="sr-only">Period</legend>
          {HISTORY_PERIODS.map((period) => (
            <Button
              key={period}
              type="button"
              size="xs"
              variant={hours === period ? 'secondary' : 'ghost'}
              aria-pressed={hours === period}
              className="px-1.5 aria-pressed:text-foreground"
              onClick={() => setHours(period)}
            >
              {period} h
            </Button>
          ))}
        </fieldset>

        {history && !isError && history.items.length > 0 && (
          <>
            <SensorHistoryInfo history={history} hours={hours} />
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Expand chart"
              title="Expand chart"
              onClick={() => setIsExpanded(true)}
            >
              <Maximize2Icon aria-hidden="true" />
            </Button>
          </>
        )}
      </div>

      {isPending ? (
        <p role="status" className="text-xs text-muted-foreground">
          Loading measurement history...
        </p>
      ) : isError ? (
        <div role="alert" className="space-y-2">
          <p className="text-xs text-destructive">Failed to load measurement history.</p>
          <Button variant="outline" size="sm" disabled={isFetching} onClick={() => refetch()}>
            Retry
          </Button>
        </div>
      ) : history.items.length === 0 ? (
        <p className="text-xs text-muted-foreground">No measurements available for this period.</p>
      ) : isExpanded ? null : (
        // Hidden while expanded: two polled charts would double the rendering work.
        renderCharts('compact')
      )}

      <Dialog open={isExpanded} onOpenChange={setIsExpanded}>
        <DialogContent className="sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>History — {sensorCode}</DialogTitle>
            <DialogDescription>Last {hours === 1 ? 'hour' : `${hours} hours`}</DialogDescription>
          </DialogHeader>
          {renderCharts('large')}
        </DialogContent>
      </Dialog>
    </section>
  );
}
