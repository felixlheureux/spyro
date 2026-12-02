import { format, parseISO } from 'date-fns';
import { Info } from 'lucide-react';
import type { TelemetryHistoryResponse } from '@spyro/contracts';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';

type SensorHistoryInfoProps = {
  history: TelemetryHistoryResponse;
  hours: number;
};

export function SensorHistoryInfo({ history, hours }: SensorHistoryInfoProps) {
  const periodLabel = hours === 1 ? 'last hour' : `last ${hours} hours`;
  const firstReading = history.items[0];
  const lastReading = history.items.at(-1);
  const hasSingleTimestamp = Boolean(
    firstReading && lastReading && firstReading.observedAt === lastReading.observedAt,
  );
  const hasLimitation = hasSingleTimestamp || history.downsampled;

  return (
    <Popover>
      <PopoverTrigger
        aria-label={hasLimitation ? 'History information — limited data' : 'History information'}
        render={<Button variant="ghost" size="icon-sm" className="relative" />}
      >
        <Info className="size-4" aria-hidden="true" />

        {hasLimitation && (
          // A neutral dot: limited data is a note about the chart, not an alert.
          <span
            aria-hidden="true"
            className="absolute top-1 right-1 size-1.5 rounded-full bg-primary"
          />
        )}
      </PopoverTrigger>

      <PopoverContent align="end" className="max-w-[90vw]">
        <PopoverTitle>History information</PopoverTitle>

        <p className="text-muted-foreground">Requested period: {periodLabel}.</p>

        <p>
          {history.totalReadings} measurements available over the {periodLabel}.
        </p>

        {firstReading && lastReading && (
          <p className="text-xs text-muted-foreground">
            Available measurements:{' '}
            <time dateTime={firstReading.observedAt}>
              {format(parseISO(firstReading.observedAt), 'dd/MM/yyyy HH:mm:ss')}
            </time>
            {firstReading.observedAt !== lastReading.observedAt && (
              <>
                {' – '}
                <time dateTime={lastReading.observedAt}>
                  {format(parseISO(lastReading.observedAt), 'dd/MM/yyyy HH:mm:ss')}
                </time>
              </>
            )}
          </p>
        )}

        {history.totalReadings === 1 && (
          <p role="status">
            Only one measurement is available. More measurements are needed to observe a trend.
          </p>
        )}

        {history.totalReadings > 1 && hasSingleTimestamp && (
          <p role="status">
            All available measurements fall within a single chart point. More measurements are
            needed to observe a trend.
          </p>
        )}

        {history.downsampled && (
          <p role="status">
            The chart averages {history.totalReadings} measurements into {history.items.length}{' '}
            points. Brief variations may not appear.
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
