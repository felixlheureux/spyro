import { memo, useMemo } from 'react';
import { format, parseISO } from 'date-fns';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  ReferenceLine,
  XAxis,
  YAxis,
  type DotItemDotProps,
} from 'recharts';
import type { TelemetryHistoryResponse } from '@spyro/contracts';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import type { TelemetryGraphConfig } from './telemetry-graphs';
import { addTelemetryGaps } from './telemetry-gaps';

type TelemetryGraphProps = {
  history: TelemetryHistoryResponse;
  graph: TelemetryGraphConfig;
  // Alert reference average, drawn as a dashed line.
  referenceValue?: number | null;
  // Compact in the side panel, large in the expanded view.
  size?: 'compact' | 'large';
};

// Memoized: the history polls every second, and a re-render with the same data must not
// rebuild a 1000-point chart.
export const TelemetryGraph = memo(function TelemetryGraph({
  history,
  graph,
  referenceValue = null,
  size = 'compact',
}: TelemetryGraphProps) {
  // History items are already averaged per time bucket by the API.
  const data = useMemo(
    () =>
      addTelemetryGaps(
        history.items.map((item) => ({
          timestamp: parseISO(item.observedAt).getTime(),
          average: item[graph.key],
        })),
      ),
    [history.items, graph.key],
  );
  // A value with no neighbour has no line to show it, so it gets a dot. Recharts calls the
  // dot renderer for every point on every render (hover included): skip it when no point
  // is isolated, which is the usual continuous case.
  const hasIsolatedPoint = useMemo(
    () =>
      data.some(
        (point, index) =>
          point.average !== null &&
          (data[index - 1]?.average ?? null) === null &&
          (data[index + 1]?.average ?? null) === null,
      ),
    [data],
  );

  if (!data.some((point) => point.average !== null)) {
    return (
      <figure aria-label={`${graph.label} (${graph.unit})`} className="min-w-0 space-y-2">
        <figcaption className="text-xs text-muted-foreground">
          {graph.label} ({graph.unit})
        </figcaption>

        <p role="status" className="text-xs text-muted-foreground">
          No values available for this period.
        </p>
      </figure>
    );
  }

  const renderIsolatedDot = ({ cx, cy, index }: DotItemDotProps) => {
    const point = data[index];

    if (!point || point.average === null || typeof cx !== 'number' || typeof cy !== 'number') {
      return null;
    }

    const previous = data[index - 1];
    const next = data[index + 1];

    if ((previous && previous.average !== null) || (next && next.average !== null)) {
      return null;
    }

    return (
      <circle
        key={point.timestamp}
        cx={cx}
        cy={cy}
        r={4}
        fill="var(--color-average)"
        stroke="var(--color-average)"
      />
    );
  };

  const chartConfig = {
    average: {
      label: `${graph.label} (${graph.unit})`,
      color: graph.color,
    },
  } satisfies ChartConfig;

  return (
    <figure aria-label={`${graph.label} (${graph.unit})`} className="min-w-0 space-y-2">
      <figcaption className="text-xs text-muted-foreground">
        {graph.label} ({graph.unit})
      </figcaption>

      <ChartContainer
        config={chartConfig}
        className={`${size === 'large' ? 'h-96 text-xs' : 'h-44 text-[10px]'} w-full min-w-0 aspect-auto`}
      >
        <ComposedChart
          accessibilityLayer
          data={data}
          margin={{ top: 4, right: 8, left: 0, bottom: 0 }}
        >
          <CartesianGrid vertical={false} />

          <XAxis
            dataKey="timestamp"
            type="number"
            scale="time"
            domain={[parseISO(history.from).getTime(), parseISO(history.to).getTime()]}
            tickFormatter={(value: number) => format(value, 'HH:mm')}
            tickCount={3}
            tickLine={false}
            axisLine={false}
            minTickGap={20}
          />

          <YAxis
            domain={graph.domain ?? ['auto', 'auto']}
            allowDataOverflow={false}
            width={36}
            tickLine={false}
            axisLine={false}
          />

          <ChartTooltip
            content={
              <ChartTooltipContent
                labelFormatter={(_, payload) => {
                  const timestamp = payload[0]?.payload?.timestamp;

                  return typeof timestamp === 'number'
                    ? format(timestamp, 'dd/MM/yyyy HH:mm:ss')
                    : '';
                }}
              />
            }
          />

          {referenceValue !== null && (
            <ReferenceLine
              y={referenceValue}
              stroke="var(--muted-foreground)"
              strokeDasharray="4 3"
              ifOverflow="extendDomain"
            />
          )}

          <Area
            dataKey="average"
            type="monotoneX"
            stroke="var(--color-average)"
            strokeWidth={2}
            fill="var(--color-average)"
            fillOpacity={0.2}
            baseValue="dataMin"
            connectNulls={false}
            dot={hasIsolatedPoint ? renderIsolatedDot : false}
            activeDot={{ r: 4 }}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ChartContainer>
      {referenceValue !== null && (
        <p className="text-xs text-muted-foreground">
          ┄ 5-min average at detection: {referenceValue.toFixed(1)}
          {graph.unit === '%' ? '' : ' '}
          {graph.unit}
        </p>
      )}
    </figure>
  );
});
