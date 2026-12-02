import { readFile } from 'node:fs/promises';
import type * as FileSystem from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { TelemetryBatchRequestSchema } from '@spyro/contracts';

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof FileSystem>();
  return { ...actual, readFile: vi.fn(actual.readFile) };
});
vi.mock('pino', () => ({ default: () => ({ info: vi.fn(), error: vi.fn(), warn: vi.fn() }) }));

const previousInterruptListeners = process.listeners('SIGINT');
const previousTerminateListeners = process.listeners('SIGTERM');

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  for (const [signal, previous] of [
    ['SIGINT', previousInterruptListeners],
    ['SIGTERM', previousTerminateListeners],
  ] as const) {
    for (const listener of process.listeners(signal)) {
      if (!previous.includes(listener)) process.removeListener(signal, listener);
    }
  }
});

it('loads local files once and sends newly generated batches for active and inactive sensors every tick', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-10-26T12:16:00Z'));
  vi.stubEnv('API_BASE_URL', 'http://localhost:8080');
  vi.stubEnv('TELEMETRY_INTERVAL_MS', '1000');
  const sensor = {
    id: '550e8400-e29b-41d4-a716-446655440000',
    code: 'SN-TREMBLANT-001',
    disabledAt: null,
  };
  const inactiveSensor = {
    id: '550e8400-e29b-41d4-a716-446655440001',
    code: 'SN-TREMBLANT-002',
    disabledAt: '2026-10-25T12:00:00.000Z',
  };
  const sent: unknown[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      sent.push(JSON.parse(String(init.body)));
      return { ok: true };
    }
    return {
      ok: true,
      json: async () =>
        url.endsWith('/api/fires/exposure') ? { sensors: [] } : [sensor, inactiveSensor],
    };
  });
  vi.stubGlobal('fetch', fetch);
  await import('../src/index.js');
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  expect(readFile).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1000);
  expect(sent).toHaveLength(1);
  const first = TelemetryBatchRequestSchema.parse(sent[0]);
  expect(first.items).toHaveLength(2);
  expect(first.items[0]).toMatchObject({ sensorId: sensor.id, smoke: 0, battery: 94 });
  expect(first.items[1]).toMatchObject({ sensorId: inactiveSensor.id, smoke: 0 });
  await vi.advanceTimersByTimeAsync(1000);
  expect(sent).toHaveLength(2);
  expect(TelemetryBatchRequestSchema.parse(sent[1]).items[0].observedAt).not.toBe(
    first.items[0].observedAt,
  );
  expect(readFile).toHaveBeenCalledTimes(2);
  sensor.code = 'UNKNOWN-SENSOR';
  await vi.advanceTimersByTimeAsync(1000);
  expect(sent).toHaveLength(2);
  sensor.code = 'SN-TREMBLANT-001';
  await vi.advanceTimersByTimeAsync(1000);
  expect(sent).toHaveLength(3);
  expect(readFile).toHaveBeenCalledTimes(2);
});
