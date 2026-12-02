import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { sql } from 'drizzle-orm';
import pg from 'pg';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../config/index.js';
import { logger } from '../logging/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function runMigrations() {
  const config = loadConfig();
  const pool = new pg.Pool({
    connectionString: config.databaseUrl,
    max: 1,
  });

  try {
    const db = drizzle(pool);
    logger.info('Ensuring PostGIS extension exists...');
    await db.execute(sql`CREATE EXTENSION IF NOT EXISTS postgis;`);

    logger.info('Applying migrations from drizzle folder...');
    const migrationsFolder = path.resolve(__dirname, '../../../drizzle');
    await migrate(db, { migrationsFolder });

    logger.info('Migrations applied successfully.');
  } finally {
    await pool.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runMigrations()
    .then(() => process.exit(0))
    .catch((err) => {
      logger.error({ err }, 'Migration failed');
      process.exit(1);
    });
}
