import { Router, type IRouter } from 'express';
import { CallRequestSchema, type CallRecord, type CallStartResponse } from '@spyro/contracts';
import { loadConfig } from '../../platform/config/index.js';
import { AppError } from '../../platform/errors/index.js';
import { findRecentCalls, insertCall } from './database.js';
import type { CallEntry } from './schema.js';
import { createVoiceToken, getTelephonyCredentials } from './twilio.js';

export const callsRouter: IRouter = Router();

const HISTORY_LIMIT = 20;

function toCallRecord(entry: CallEntry): CallRecord {
  return {
    id: entry.id,
    number: entry.number,
    status: entry.status,
    calledAt: entry.calledAt.toISOString(),
  };
}

// GET /api/calls — most recent calls first.
callsRouter.get('/calls', async (_req, res, next) => {
  try {
    const entries = await findRecentCalls(HISTORY_LIMIT);
    res.status(200).json(entries.map(toCallRecord));
  } catch (err) {
    next(err);
  }
});

// POST /api/calls — records the attempt, then gives the browser a token to place the call.
callsRouter.post('/calls', async (req, res, next) => {
  try {
    const { number } = CallRequestSchema.parse(req.body);
    const calledAt = new Date();
    const credentials = getTelephonyCredentials(loadConfig());

    if (!credentials) {
      // The attempt stays in the history even though no call could be made.
      await insertCall({ number, status: 'failed', calledAt });
      throw new AppError('TELEPHONY_NOT_CONFIGURED', 503, 'Phone (VoIP) service not connected.');
    }

    const call = await insertCall({ number, status: 'started', calledAt });
    const response: CallStartResponse = {
      call: toCallRecord(call),
      token: createVoiceToken(credentials, calledAt),
    };
    res.status(201).json(response);
  } catch (err) {
    next(err);
  }
});
