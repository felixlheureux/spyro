import { Pie, PieChart } from 'recharts';
import type { TelemetryHistoryResponse } from '@spyro/contracts';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import { buildWindRoseData } from './wind-rose';

type WindRoseProps = {
  history: TelemetryHistoryResponse;
  size?: 'compact' | 'large';
};

const chartConfig = {
  size: {
    label: 'Wind Direction',
  },
} satisfies ChartConfig;

export function WindRose({ history, size = 'compact' }: WindRoseProps) {
  const { sectors, directionalCount, calmCount } = buildWindRoseData(history.items);

  const maxCount = Math.max(...sectors.map((sector) => sector.count));
  const maxPercentage = directionalCount > 0 ? (maxCount / directionalCount) * 100 : 0;

  const data = sectors.map((sector) => {
    const ratio = maxCount > 0 ? sector.count / maxCount : 0;
    const hue = 120 * (1 - ratio);

    return {
      ...sector,
      // Equal sizes keep all eight compass sectors visible.
      size: 1,
      fill: `hsl(${hue} 70% 45%)`,
    };
  });

  return (
    <figure aria-label="Wind Direction" className="min-w-0 space-y-2">
      <figcaption className="text-xs text-muted-foreground">Wind Direction</figcaption>

      {directionalCount === 0 ? (
        <p className="text-xs text-muted-foreground">
          No directional wind observations are available for this period.
        </p>
      ) : (
        <>
          <ChartContainer
            config={chartConfig}
            className={`${size === 'large' ? 'h-96 text-xs' : 'h-48 text-[10px]'} w-full min-w-0 aspect-auto`}
          >
            <PieChart accessibilityLayer>
              <Pie
                data={data}
                dataKey="size"
                nameKey="direction"
                innerRadius="50%"
                outerRadius="75%"
                startAngle={112.5}
                endAngle={-247.5}
                paddingAngle={0}
                stroke="var(--background)"
                strokeWidth={2}
                labelLine={false}
                label={({ x, y, name }) => (
                  <text
                    x={x}
                    y={y}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="var(--foreground)"
                  >
                    {name}
                  </text>
                )}
                isAnimationActive={false}
              />

              <ChartTooltip
                cursor={false}
                content={
                  <ChartTooltipContent
                    hideLabel
                    formatter={(_value, name) => {
                      const sector = data.find((item) => item.direction === name);

                      if (!sector) {
                        return null;
                      }

                      return (
                        <div className="space-y-1">
                          <p className="font-medium">From {sector.direction}</p>
                          <p className="text-muted-foreground">
                            {sector.count} observations ({sector.percentage.toFixed(1)}%)
                          </p>
                        </div>
                      );
                    }}
                  />
                }
              />
            </PieChart>
          </ChartContainer>

          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">Observation frequency</p>

            <div
              className="h-2 rounded-full"
              style={{
                background:
                  'linear-gradient(to right, hsl(120 70% 45%), hsl(60 70% 45%), hsl(0 70% 45%))',
              }}
            />

            <div className="flex justify-between text-xs text-muted-foreground">
              <span>0%</span>
              <span>{maxPercentage.toFixed(1)}%</span>
            </div>
          </div>

          <ul className="sr-only">
            {sectors.map((sector) => (
              <li key={sector.direction}>
                {sector.direction}: {sector.count} observations ({sector.percentage.toFixed(1)}%).
              </li>
            ))}
          </ul>
        </>
      )}

      {calmCount > 0 && (
        <p className="text-xs text-muted-foreground">
          {calmCount} calm wind observations excluded from direction frequencies.
        </p>
      )}
    </figure>
  );
}
