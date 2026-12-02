import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { focusManager, onlineManager, QueryClient, QueryObserver } from '@tanstack/react-query';
import {
  FireStartResponseSchema,
  FireStateResponseSchema,
  type FireCurrentResponse,
} from '@spyro/contracts';
import scenario from '../../../../../../data/fixtures/fire-simulation/scenario.json' with { type: 'json' };
import { api } from '@/api';

let client: QueryClient;
const subscriptions: (() => void)[] = [];
const scenarioStartResponse = FireStartResponseSchema.parse(scenario.startResponse);

beforeEach(() => {
  vi.useFakeTimers();
  client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  client.mount();
});

afterEach(() => {
  subscriptions.splice(0).forEach((unsubscribe) => unsubscribe());
  client.unmount();
  client.clear();
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Fire polling', () => {
  it('polls discovery every 5 s at rest and every second during a fire', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'idle' }) });
    vi.stubGlobal('fetch', fetch);
    const observer = new QueryObserver(client, api.fires.current({ poll: true }));
    subscriptions.push(observer.subscribe(() => {}));
    await vi.advanceTimersByTimeAsync(4_900);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(100);
    expect(fetch).toHaveBeenCalledTimes(2);

    fetch.mockResolvedValue({
      ok: true,
      json: async () => ({ status: 'active', fire: scenarioStartResponse }),
    });
    client.setQueryData<FireCurrentResponse>(api.fires.current().queryKey, () => ({
      status: 'active',
      fire: scenarioStartResponse,
    }));
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetch).toHaveBeenCalledTimes(4);

    fetch.mockResolvedValue({ ok: true, json: async () => ({ status: 'idle' }) });
    client.setQueryData(api.fires.current().queryKey, { status: 'idle' });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetch).toHaveBeenCalledTimes(6);
  });

  it('discovers a fire started from another browser while at rest', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'idle' }) });
    vi.stubGlobal('fetch', fetch);
    const observer = new QueryObserver(client, api.fires.current({ poll: true }));
    subscriptions.push(observer.subscribe(() => {}));
    await vi.advanceTimersByTimeAsync(0);
    expect(observer.getCurrentResult().data).toEqual({ status: 'idle' });

    fetch.mockResolvedValue({
      ok: true,
      json: async () => ({ status: 'active', fire: scenario.startResponse }),
    });
    await vi.advanceTimersByTimeAsync(5000);
    expect(observer.getCurrentResult().data).toEqual({
      status: 'active',
      fire: scenario.startResponse,
    });
  });

  it('polls while the first ignition is still being persisted', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({ status: 'starting' }) });
    vi.stubGlobal('fetch', fetch);
    const observer = new QueryObserver(client, api.fires.current({ poll: true }));
    subscriptions.push(observer.subscribe(() => {}));
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('discovers a pending user start without needing idle polling beforehand', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({ status: 'starting' }) });
    vi.stubGlobal('fetch', fetch);
    client.setQueryData(api.fires.current().queryKey, { status: 'idle' });
    const observer = new QueryObserver(
      client,
      api.fires.current({ poll: true, startPending: true }),
    );
    subscriptions.push(observer.subscribe(() => {}));
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(observer.getCurrentResult().data).toEqual({ status: 'starting' });
  });

  it('caps failed discovery at three attempts even with cached activity and browser events', async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('Network unavailable'));
    vi.stubGlobal('fetch', fetch);
    const options = api.fires.current({ poll: true });
    const cached: FireCurrentResponse = { status: 'active', fire: scenarioStartResponse };
    client.setQueryData(options.queryKey, cached);
    const observer = new QueryObserver(client, options);
    const unsubscribe = observer.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(observer.getCurrentResult().isError).toBe(true);
    expect(observer.getCurrentResult().data).toEqual(cached);
    unsubscribe();
    subscriptions.push(observer.subscribe(() => {}));
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetch).toHaveBeenCalledTimes(3);

    // A successful manual retry resumes the slow polling at rest.
    fetch.mockResolvedValue({ ok: true, json: async () => ({ status: 'idle' }) });
    await observer.refetch();
    expect(fetch).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetch).toHaveBeenCalledTimes(6);
    expect(observer.getCurrentResult().data).toEqual({ status: 'idle' });
  });

  it('keeps reading persisted burning cells after stop, then stops when all are burned', async () => {
    const initial = scenario.snapshots.initial;
    const final = {
      ...initial,
      cells: initial.cells.map((cell) => ({ ...cell, state: 'burned' })),
    };
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => initial });
    vi.stubGlobal('fetch', fetch);
    const observer = new QueryObserver(
      client,
      api.fires.state(initial.simulationId, { running: false }),
    );
    subscriptions.push(observer.subscribe(() => {}));
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetch).toHaveBeenCalledTimes(2);
    fetch.mockResolvedValue({ ok: true, json: async () => final });
    await vi.advanceTimersByTimeAsync(1000);
    expect(observer.getCurrentResult().data).toEqual(final);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('retains the last snapshot and stops automatic reads after three failures', async () => {
    const snapshot = FireStateResponseSchema.parse(scenario.snapshots.initial);
    const options = api.fires.state(snapshot.simulationId);
    client.setQueryData(options.queryKey, snapshot);
    const fetch = vi.fn().mockRejectedValue(new TypeError('Network unavailable'));
    vi.stubGlobal('fetch', fetch);
    const observer = new QueryObserver(client, options);
    subscriptions.push(observer.subscribe(() => {}));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(observer.getCurrentResult().data).toEqual(snapshot);
    expect(observer.getCurrentResult().isError).toBe(true);
  });

  it('continues consulting an active runner even if its latest snapshot has no burning cells', async () => {
    const snapshot = { ...scenario.snapshots.initial, cells: [] };
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => snapshot });
    vi.stubGlobal('fetch', fetch);
    const observer = new QueryObserver(client, api.fires.state(snapshot.simulationId));
    subscriptions.push(observer.subscribe(() => {}));
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('does not periodically reload the static grid, including after an exhausted retry series', async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('Network unavailable'));
    vi.stubGlobal('fetch', fetch);
    const observer = new QueryObserver(client, api.fires.grid());
    subscriptions.push(observer.subscribe(() => {}));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(fetch).toHaveBeenCalledTimes(3);
    fetch.mockResolvedValue({ ok: true, json: async () => ({ cells: [] }) });
    await observer.refetch();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(observer.getCurrentResult().data).toEqual({ cells: [] });
  });
});
