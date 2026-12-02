import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import { loadConfig } from '../config/index.js';
import * as sensorsSchema from '../../modules/sensors/schema.js';
import * as firesSchema from '../../modules/fires/schema.js';
import * as alertsSchema from '../../modules/alerts/schema.js';

const config = loadConfig();

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 10,
});

export const db = drizzle(pool, {
  schema: {
    ...sensorsSchema,
    ...firesSchema,
    ...alertsSchema,
  },
});

export async function checkDatabaseHealth(): Promise<boolean> {
  try {
    await db.execute(sql`SELECT 1`);
    return true;
  } catch {
    return false;
  }
}
