import { mutationOptions, queryOptions } from '@tanstack/react-query';
import {
  FireCurrentResponseSchema,
  FireGridResponseSchema,
  FireGridOutlineResponseSchema,
  FireSimulationIdSchema,
  FireStartRequestSchema,
  FireStartResponseSchema,
  FireStopResponseSchema,
  FireStateResponseSchema,
  type FireStartRequest,
  type FireCurrentResponse,
} from '@spyro/contracts';
import { apiClient, ApiError } from './client.js';

export const FIRE_STATE_POLL_INTERVAL_MS = 1000;
// At rest, discovery still polls slowly so a fire started from another browser appears.
export const FIRE_DISCOVERY_POLL_INTERVAL_MS = 5000;
const CURRENT_FIRE_QUERY_KEY = ['fires', 'current'] as const;

const fireReadOptions = {
  staleTime: Infinity,
  retry: 2,
  retryDelay: 1000,
  retryOnMount: false,
  refetchOnMount: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const;

export const firesApi = {
  current: ({
    poll = false,
    startPending = false,
  }: { poll?: boolean; startPending?: boolean } = {}) =>
    queryOptions({
      ...fireReadOptions,
      queryKey: CURRENT_FIRE_QUERY_KEY,
      queryFn: async ({ signal }) =>
        FireCurrentResponseSchema.parse(await apiClient<unknown>('/api/fires/current', { signal })),
      refetchInterval: (query) => {
        if (!poll || query.state.status === 'error') return false;
        return startPending ||
          query.state.data?.status === 'active' ||
          query.state.data?.status === 'starting'
          ? FIRE_STATE_POLL_INTERVAL_MS
          : FIRE_DISCOVERY_POLL_INTERVAL_MS;
      },
    }),
  grid: () =>
    queryOptions({
      ...fireReadOptions,
      queryKey: ['fires', 'grid'] as const,
      queryFn: async ({ signal }) => {
        const response = await apiClient<unknown>('/api/fires/grid', { signal });
        return FireGridResponseSchema.parse(response);
      },
    }),
  gridOutline: () =>
    queryOptions({
      ...fireReadOptions,
      queryKey: ['fires', 'grid', 'outline'] as const,
      queryFn: async ({ signal }) =>
        FireGridOutlineResponseSchema.parse(
          await apiClient<unknown>('/api/fires/grid/outline', { signal }),
        ),
    }),
  start: () =>
    mutationOptions({
      mutationKey: ['fires', 'start'] as const,
      // A lost response does not prove the fire failed to start.
      retry: false,
      mutationFn: async (request: FireStartRequest) => {
        const body = FireStartRequestSchema.parse(request);
        const response = await apiClient<unknown>('/api/fires', {
          method: 'POST',
          body: JSON.stringify(body),
        });
        return FireStartResponseSchema.parse(response);
      },
      onSuccess: async (fire, _request, _mutationContext, context) => {
        // A discovery started before this ACK must not restore the previous fire.
        await context.client.cancelQueries({ queryKey: CURRENT_FIRE_QUERY_KEY });
        context.client.setQueryData<FireCurrentResponse>(CURRENT_FIRE_QUERY_KEY, () => ({
          status: 'active',
          fire,
        }));
      },
      onError: async (error, _request, _mutationContext, context) => {
        if (!(error instanceof ApiError) || error.status === 409 || error.status >= 500) {
          await context.client.cancelQueries({ queryKey: CURRENT_FIRE_QUERY_KEY });
          await context.client.invalidateQueries({ queryKey: CURRENT_FIRE_QUERY_KEY });
        }
      },
    }),
  stop: () =>
    mutationOptions({
      mutationKey: ['fires', 'stop'] as const,
      retry: false,
      mutationFn: async (simulationId: string) => {
        const id = FireSimulationIdSchema.parse(simulationId);
        const response = FireStopResponseSchema.parse(
          await apiClient<unknown>(`/api/fires/${id}/stop`, { method: 'POST' }),
        );
        if (response.simulationId !== id) {
          throw new Error('Fire stop response did not match the requested simulation.');
        }
        return response;
      },
      onSuccess: async (_response, simulationId, _mutationContext, context) => {
        await context.client.cancelQueries({ queryKey: CURRENT_FIRE_QUERY_KEY });
        // Only this confirmed end is idle; never overwrite a newer fire's metadata.
        context.client.setQueryData<FireCurrentResponse>(CURRENT_FIRE_QUERY_KEY, (current) =>
          current?.status === 'active' && current.fire.simulationId === simulationId
            ? { status: 'idle' }
            : current,
        );
        await Promise.all([
          context.client.invalidateQueries({ queryKey: CURRENT_FIRE_QUERY_KEY }),
          context.client.invalidateQueries({ queryKey: ['fires', 'state', simulationId] }),
        ]);
      },
      onError: async (_error, _simulationId, _mutationContext, context) => {
        // A failed acknowledgement can still follow a completed server-side stop.
        await context.client.cancelQueries({ queryKey: CURRENT_FIRE_QUERY_KEY });
        await context.client.invalidateQueries({ queryKey: CURRENT_FIRE_QUERY_KEY });
      },
    }),
  state: (simulationId: string | null, { running = true }: { running?: boolean } = {}) =>
    queryOptions({
      ...fireReadOptions,
      queryKey: ['fires', 'state', simulationId] as const,
      enabled: Boolean(simulationId),
      // Every poll brings a new snapshot (`asOf`): comparing thousands of cells deeply
      // to keep unchanged ones would cost more than it saves.
      structuralSharing: false,
      queryFn: async ({ signal }) => {
        if (!simulationId) {
          throw new Error('A simulation ID is required to fetch fire state.');
        }

        const id = FireSimulationIdSchema.parse(simulationId);
        const response = FireStateResponseSchema.parse(
          await apiClient<unknown>(`/api/fires/${id}/state`, { signal }),
        );

        if (response.simulationId !== simulationId) {
          throw new Error('Fire state response did not match the requested simulation.');
        }

        return response;
      },
      // Stopping propagation does not end combustion intervals already persisted.
      refetchInterval: (query) =>
        query.state.status !== 'error' &&
        (running ||
          !query.state.data ||
          query.state.data.cells.some((cell) => cell.state === 'burning'))
          ? FIRE_STATE_POLL_INTERVAL_MS
          : false,
    }),
};
