import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { db, pool } from './index.js';
import { sensors, telemetry } from '../../modules/sensors/schema.js';
import { logger } from '../logging/index.js';
import {
  generateSensorLocations,
  pseudoRandom,
} from '../seed-data/sensor-placement/land-placement.js';

export async function seedDatabase({ onlyIfEmpty = false } = {}) {
  // Checking and creating the fleet must be atomic, including concurrent launches.
  return db.transaction(async (transaction) => {
    await transaction.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended('spyro:sensor-seed', 0))`,
    );
    if (onlyIfEmpty) {
      const existing = await transaction.select({ id: sensors.id }).from(sensors).limit(1);
      if (existing.length > 0) {
        logger.info('Existing sensor fleet preserved');
        return { seeded: false };
      }
    }
    logger.info('Seeding database with deterministic sensor fleet...');
    const rand = pseudoRandom(42);

    // Clear existing data
    if (!onlyIfEmpty) {
      await transaction.delete(telemetry);
      await transaction.delete(sensors);
    }

    const sensorCount = 100;
    // The whole monitored area (-74.53..-74.47, 46.18..46.22), inset ~150 m from its edge.
    const locations = generateSensorLocations(sensorCount, rand, {
      minLongitude: -74.528,
      maxLongitude: -74.472,
      minLatitude: 46.1815,
      maxLatitude: 46.2185,
    });
    const insertedSensors = [];

    for (let i = 1; i <= sensorCount; i++) {
      const code = `SN-TREMBLANT-${String(i).padStart(3, '0')}`;

      const [sensor] = await transaction
        .insert(sensors)
        .values({
          code,
          location: locations[i - 1],
        })
        .returning();

      insertedSensors.push(sensor);
    }

    logger.info({ sensorCount: insertedSensors.length }, 'Sensors seeded successfully.');

    // Add initial baseline telemetry for each sensor
    const now = new Date();
    for (const sensor of insertedSensors) {
      const temp = 22 + (rand() * 4 - 2);
      const hum = 45 + (rand() * 10 - 5);
      const wind = 15 + (rand() * 6 - 3);
      const windDir = Math.floor(rand() * 360);
      const smoke = Math.max(0, Number((rand() * 0.05).toFixed(3)));
      const battery = 90 + Math.floor(rand() * 10);

      await transaction.insert(telemetry).values({
        sensorId: sensor.id,
        observedAt: now,
        temperature: Number(temp.toFixed(1)),
        humidity: Number(hum.toFixed(1)),
        windSpeed: Number(wind.toFixed(1)),
        windDirection: windDir,
        smoke,
        battery,
      });
    }

    logger.info('Initial telemetry seeded successfully.');
    return { seeded: true };
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  seedDatabase()
    .then(() => {
      logger.info('Seeding complete.');
      process.exit(0);
    })
    .catch((err) => {
      logger.error({ err }, 'Seeding failed');
      process.exit(1);
    })
    .finally(async () => {
      await pool.end();
    });
}
