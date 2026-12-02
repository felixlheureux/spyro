import { sql } from 'drizzle-orm';
import { check, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { CallStatus } from '@spyro/contracts';

// Call history: every call attempt from the dialer, kept for traceability.
export const calls = pgTable(
  'calls',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    number: text('number').notNull(),
    status: text('status').$type<CallStatus>().notNull(),
    calledAt: timestamp('called_at', { withTimezone: true }).notNull(),
  },
  (table) => [check('calls_status_valid', sql`${table.status} IN ('started', 'failed')`)],
);

export type CallEntry = typeof calls.$inferSelect;
