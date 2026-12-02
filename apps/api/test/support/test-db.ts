import { sql } from 'drizzle-orm';
import { inject } from 'vitest';
import { sensors, telemetry } from '../../src/modules/sensors/schema.js';

const databaseUrl = inject('testDatabaseUrl');
if (!databaseUrl) {
  throw new Error('Integration tests require the database URL provided by Testcontainers.');
}

// The application creates its pool at import time, after this container URL is set.
process.env.DATABASE_URL = databaseUrl;
const { db, pool } = await import('../../src/platform/database/index.js');

export async function resetDatabase(): Promise<void> {
  await db.execute(
    sql`TRUNCATE TABLE "calls", "alerts", "telemetry", "sensors", "cell_combustions", "simulation_cells" CASCADE;`,
  );
}

export async function seedTestSensor(
  data: {
    code: string;
    location: [number, number];
    disabledAt?: Date | null;
  } = {
    code: 'SENSOR-001',
    location: [-74.5, 46.2] as [number, number],
    disabledAt: null,
  },
) {
  const [created] = await db.insert(sensors).values(data).returning();
  return created;
}

export { db, pool, sensors, telemetry };
