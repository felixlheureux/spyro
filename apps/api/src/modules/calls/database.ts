import { desc } from 'drizzle-orm';
import type { CallStatus } from '@spyro/contracts';
import { db } from '../../platform/database/index.js';
import { calls, type CallEntry } from './schema.js';

export async function insertCall(values: {
  number: string;
  status: CallStatus;
  calledAt: Date;
}): Promise<CallEntry> {
  const [call] = await db.insert(calls).values(values).returning();
  return call;
}

export async function findRecentCalls(limit: number): Promise<CallEntry[]> {
  return db.select().from(calls).orderBy(desc(calls.calledAt), desc(calls.id)).limit(limit);
}
