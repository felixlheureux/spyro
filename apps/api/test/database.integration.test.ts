import { describe, it, expect } from 'vitest';
import { sql } from 'drizzle-orm';
import { db, sensors } from './support/test-db.js';

describe('PostGIS Integration with Testcontainers', () => {
  it('uses the migrated Testcontainers database', async () => {
    const result = await db.execute(sql`SELECT current_database() AS database_name`);
    expect(result.rows).toEqual([{ database_name: 'spyro_test' }]);
    expect(await db.select().from(sensors)).toEqual([]);
  });

  it('inserts and performs a spatial PostGIS query on sensors', async () => {
    const [inserted] = await db
      .insert(sensors)
      .values({
        code: 'TEST-SENSOR-1',
        location: [-74.5, 46.2],
        disabledAt: null,
      })
      .returning();

    expect(inserted).toBeDefined();
    expect(inserted.code).toBe('TEST-SENSOR-1');

    // Query within 5000 meters using ST_DWithin
    const result = await db.execute(sql`
      SELECT id, code, ST_AsText(location) as location_text
      FROM sensors
      WHERE ST_DWithin(
        location::geography,
        ST_SetSRID(ST_MakePoint(-74.501, 46.201), 4326)::geography,
        5000
      );
    `);

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].code).toBe('TEST-SENSOR-1');
  });
});
