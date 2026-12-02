import waterAreas from '../../../../../../data/fixtures/sensor-placement/water-areas.json' with { type: 'json' };
// Clipped to the whole monitored area: covers lakes the central extract above does not reach.
import monitoredWaterAreas from '../../../../../../data/fixtures/fire-simulation/water-areas.json' with { type: 'json' };
import transportRoutes from '../../../../../../data/fixtures/sensor-placement/transport-routes.json' with { type: 'json' };

type Position = [longitude: number, latitude: number];
type LinearRing = readonly Position[];
type Polygon = readonly LinearRing[];
type Polyline = readonly Position[];

type SensorBounds = {
  minLongitude: number;
  maxLongitude: number;
  minLatitude: number;
  maxLatitude: number;
};

const WATER_EDGE_CLEARANCE_METERS = 25;
const ROAD_CLEARANCE_METERS = 15;
const MAX_ATTEMPTS_PER_SENSOR = 1_000;
const MAX_ATTEMPTS_PER_CELL = 50;
// More grid cells than sensors, so cells lost to lakes do not leave the fleet short.
const CELLS_PER_SENSOR = 1.3;
const METERS_PER_DEGREE_LATITUDE = 111_320;

const waterPolygons: Polygon[] = [...waterAreas.features, ...monitoredWaterAreas.features].map(
  ({ geometry }) =>
    geometry.coordinates.map((ring) =>
      ring.map(([longitude, latitude]) => [longitude, latitude] as Position),
    ),
);
const roadLines: Polyline[] = transportRoutes.features.map(({ geometry }) =>
  geometry.coordinates.map(([longitude, latitude]) => [longitude, latitude]),
);

function pointInRing([longitude, latitude]: Position, ring: LinearRing) {
  let inside = false;

  for (let index = 0; index < ring.length - 1; index++) {
    const [startLongitude, startLatitude] = ring[index];
    const [endLongitude, endLatitude] = ring[index + 1];
    const crossesLatitude = startLatitude > latitude !== endLatitude > latitude;

    if (
      crossesLatitude &&
      longitude <
        ((endLongitude - startLongitude) * (latitude - startLatitude)) /
          (endLatitude - startLatitude) +
          startLongitude
    ) {
      inside = !inside;
    }
  }

  return inside;
}

function distanceToPolylineMeters([longitude, latitude]: Position, line: Polyline) {
  const metersPerDegreeLongitude =
    METERS_PER_DEGREE_LATITUDE * Math.cos((latitude * Math.PI) / 180);
  let minimumDistance = Number.POSITIVE_INFINITY;

  for (let index = 0; index < line.length - 1; index++) {
    const [startLongitude, startLatitude] = line[index];
    const [endLongitude, endLatitude] = line[index + 1];
    const startX = (startLongitude - longitude) * metersPerDegreeLongitude;
    const startY = (startLatitude - latitude) * METERS_PER_DEGREE_LATITUDE;
    const endX = (endLongitude - longitude) * metersPerDegreeLongitude;
    const endY = (endLatitude - latitude) * METERS_PER_DEGREE_LATITUDE;
    const segmentX = endX - startX;
    const segmentY = endY - startY;
    const segmentLengthSquared = segmentX * segmentX + segmentY * segmentY;
    const projection =
      segmentLengthSquared === 0
        ? 0
        : Math.max(0, Math.min(1, -(startX * segmentX + startY * segmentY) / segmentLengthSquared));
    const distance = Math.hypot(startX + projection * segmentX, startY + projection * segmentY);

    minimumDistance = Math.min(minimumDistance, distance);
    if (minimumDistance < WATER_EDGE_CLEARANCE_METERS) return minimumDistance;
  }

  return minimumDistance;
}

export function isSafeSensorLocation(position: Position) {
  const isInsideWater = waterPolygons.some(
    ([outerRing, ...innerRings]) =>
      pointInRing(position, outerRing) &&
      !innerRings.some((innerRing) => pointInRing(position, innerRing)),
  );

  if (isInsideWater) return false;

  const clearOfWater = waterPolygons.every((polygon) =>
    polygon.every(
      (ring) => distanceToPolylineMeters(position, ring) >= WATER_EDGE_CLEARANCE_METERS,
    ),
  );

  if (!clearOfWater) return false;

  return roadLines.every(
    (line) => distanceToPolylineMeters(position, line) >= ROAD_CLEARANCE_METERS,
  );
}

// Deterministic and evenly spread: the bounds are split into a grid of slightly more cells
// than sensors, visited in a shuffled order, with one safe location per cell. Uniform random
// draws clumped together and left large empty areas. Remaining sensors (if lakes cover too
// many cells) fall back to draws anywhere in the bounds.
export function generateSensorLocations(
  count: number,
  random: () => number,
  bounds: SensorBounds,
): Position[] {
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError('Sensor count must be a non-negative integer.');
  }

  const locations: Position[] = [];
  const longitudeSpan = bounds.maxLongitude - bounds.minLongitude;
  const latitudeSpan = bounds.maxLatitude - bounds.minLatitude;
  const draw = (minLongitude: number, minLatitude: number, width: number, height: number) => {
    const location: Position = [
      Number((minLongitude + random() * width).toFixed(6)),
      Number((minLatitude + random() * height).toFixed(6)),
    ];
    return isSafeSensorLocation(location) ? location : null;
  };

  // Grid shaped like the area in meters, so cells are roughly square.
  const middleLatitude = (bounds.minLatitude + bounds.maxLatitude) / 2;
  const aspect = (longitudeSpan * Math.cos((middleLatitude * Math.PI) / 180)) / latitudeSpan;
  const cellTarget = Math.max(1, Math.ceil(count * CELLS_PER_SENSOR));
  const columns = Math.max(1, Math.round(Math.sqrt(cellTarget * aspect)));
  const rows = Math.max(1, Math.ceil(cellTarget / columns));
  const cellWidth = longitudeSpan / columns;
  const cellHeight = latitudeSpan / rows;

  const cells = Array.from({ length: columns * rows }, (_, index) => index);
  for (let index = cells.length - 1; index > 0; index--) {
    const swap = Math.floor(random() * (index + 1));
    [cells[index], cells[swap]] = [cells[swap]!, cells[index]!];
  }

  for (const cell of cells) {
    if (locations.length === count) break;
    const minLongitude = bounds.minLongitude + (cell % columns) * cellWidth;
    const minLatitude = bounds.minLatitude + Math.floor(cell / columns) * cellHeight;
    for (let attempt = 0; attempt < MAX_ATTEMPTS_PER_CELL; attempt++) {
      const location = draw(minLongitude, minLatitude, cellWidth, cellHeight);
      if (location) {
        locations.push(location);
        break;
      }
    }
  }

  const maxAttempts = count * MAX_ATTEMPTS_PER_SENSOR;
  let attempts = 0;
  while (locations.length < count && attempts < maxAttempts) {
    attempts++;
    const location = draw(bounds.minLongitude, bounds.minLatitude, longitudeSpan, latitudeSpan);
    if (location) locations.push(location);
  }

  if (locations.length !== count) {
    throw new Error(
      `Unable to place ${count} sensors away from mapped water and roads after ${attempts} attempts. Check the GIS fixtures and sensor bounds.`,
    );
  }

  return locations;
}

export function pseudoRandom(seed: number) {
  let value = seed;

  return () => {
    value = (value * 9301 + 49297) % 233280;
    return value / 233280;
  };
}
