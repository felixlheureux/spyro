import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { addDays, differenceInMilliseconds, startOfDay } from 'date-fns';
import { sql } from 'drizzle-orm';
import { getCurrentFire, stopFire } from '../../modules/fires/service.js';
import { logger } from '../logging/index.js';
import { db, pool } from './index.js';

// Self-hosted demo only: every day starts from a fresh environment. The sensor
// fleet and the static fire grid are kept; everything they produced is cleared.
export async function resetEnvironment() {
  // Stop first so the runner does not write combustions after the history is cleared.
  await stopActiveFire();
  await db.transaction(async (transaction) => {
    await transaction.execute(
      sql`TRUNCATE TABLE "telemetry", "alerts", "cell_combustions", "calls"`,
    );
    await transaction.execute(sql`UPDATE "sensors" SET "disabled_at" = NULL`);
  });
}

async function stopActiveFire() {
  const requestId = `daily-reset-${randomUUID()}`;
  try {
    const current = await getCurrentFire(requestId);
    if (current.status === 'active') await stopFire(current.fire.simulationId, requestId);
  } catch (err) {
    // An unreachable runner has no fire to stop; the data reset still has to happen.
    logger.warn({ err }, 'Active fire could not be stopped before the environment reset');
  }
}

// Local midnight: the container sets TZ to the monitored area's time zone.
export function nextReset(now: Date) {
  return startOfDay(addDays(now, 1));
}

async function resetEveryMidnight() {
  for (;;) {
    const at = nextReset(new Date());
    logger.info({ at: at.toISOString() }, 'Next environment reset scheduled');
    await sleep(differenceInMilliseconds(at, new Date()));
    try {
      await resetEnvironment();
      logger.info('Environment reset');
    } catch (err) {
      logger.error({ err }, 'Environment reset failed; retrying next midnight');
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--now')) {
    try {
      await resetEnvironment();
      logger.info('Environment reset');
    } catch (err) {
      logger.error({ err }, 'Environment reset failed');
      process.exitCode = 1;
    } finally {
      await pool.end();
    }
  } else {
    process.on('SIGTERM', () => process.exit(0));
    await resetEveryMidnight();
  }
}
