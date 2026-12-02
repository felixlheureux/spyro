import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  interface ProvidedContext {
    testDatabaseUrl: string;
  }
}

export default async function setup(project: TestProject) {
  const ciDbUrl = process.env.TEST_DATABASE_URL;

  let connectionUri: string;
  let teardown: () => Promise<void> = async () => {};

  if (ciDbUrl) {
    connectionUri = ciDbUrl;
  } else {
    const container = await new PostgreSqlContainer('postgis/postgis:18-3.6')
      .withDatabase('spyro_test')
      .start();
    connectionUri = container.getConnectionUri();
    teardown = async () => {
      await container.stop();
    };
  }

  try {
    const pool = new pg.Pool({ connectionString: connectionUri, max: 1 });
    try {
      await migrate(drizzle(pool), {
        migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)),
      });
    } finally {
      await pool.end();
    }

    project.provide('testDatabaseUrl', connectionUri);
  } catch (error) {
    await teardown();
    throw error;
  }

  return teardown;
}
