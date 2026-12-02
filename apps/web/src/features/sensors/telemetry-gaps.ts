import { addMinutes, isAfter } from 'date-fns';

type TelemetryChartPoint = {
  timestamp: number;
  average: number | null;
};

export function addTelemetryGaps(
  points: TelemetryChartPoint[],
  maxGapMinutes = 5,
): TelemetryChartPoint[] {
  const result: TelemetryChartPoint[] = [];

  points.forEach((point, index) => {
    const previous = points[index - 1];

    if (previous) {
      const gapLimit = addMinutes(previous.timestamp, maxGapMinutes);

      if (isAfter(point.timestamp, gapLimit)) {
        result.push({
          timestamp: gapLimit.getTime(),
          average: null,
        });
      }
    }

    result.push(point);
  });

  return result;
}
