import type { TelemetryReading } from '@spyro/contracts';

const windDirections = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

export type WindRoseSector = {
  direction: string;
  count: number;
  percentage: number;
};

export function buildWindRoseData(
  readings: Pick<TelemetryReading, 'windDirection' | 'windSpeed'>[],
) {
  let directionalCount = 0;
  let calmCount = 0;

  const sectors = windDirections.map((direction) => ({
    direction,
    count: 0,
  }));

  const sectorWidth = 360 / windDirections.length;

  readings.forEach((reading) => {
    if (reading.windSpeed === 0) {
      calmCount += 1;
      return;
    }

    if (reading.windSpeed === null || reading.windDirection === null) {
      return;
    }

    const angle = reading.windDirection % 360;
    const index = Math.round(angle / sectorWidth) % sectors.length;

    sectors[index].count += 1;
    directionalCount += 1;
  });

  const result: WindRoseSector[] = sectors.map((sector) => ({
    ...sector,
    percentage: directionalCount > 0 ? (sector.count / directionalCount) * 100 : 0,
  }));

  return {
    sectors: result,
    directionalCount,
    calmCount,
  };
}
