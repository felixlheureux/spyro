import { keepPreviousData, mutationOptions, queryOptions } from '@tanstack/react-query';
import type { Sensor, TelemetryReading } from '@spyro/contracts';
import { apiClient } from './client.js';
import { TelemetryHistoryResponseSchema } from '@spyro/contracts';

export const sensorsApi = {
  list: () =>
    queryOptions({
      queryKey: ['sensors', 'list'] as const,
      queryFn: () => apiClient<Sensor[]>('/api/sensors'),
    }),
  detail: (id: string) =>
    queryOptions({
      queryKey: ['sensors', 'detail', id] as const,
      queryFn: () => apiClient<Sensor>(`/api/sensors/${id}`),
      enabled: Boolean(id),
    }),
  deactivate: () =>
    mutationOptions({
      mutationFn: (id: string) =>
        apiClient<Sensor>(`/api/sensors/${id}/deactivate`, { method: 'POST' }),
      onMutate: async (id, context) => {
        await context.client.cancelQueries({ queryKey: ['sensors'] });
        const previousList = context.client.getQueryData<Sensor[]>(['sensors', 'list']);
        const previousDetail = context.client.getQueryData<Sensor>(['sensors', 'detail', id]);
        const disabledAt = new Date().toISOString();

        context.client.setQueryData<Sensor[]>(['sensors', 'list'], (current) =>
          current?.map((sensor) => (sensor.id === id ? { ...sensor, disabledAt } : sensor)),
        );
        context.client.setQueryData<Sensor>(['sensors', 'detail', id], (current) =>
          current ? { ...current, disabledAt } : current,
        );

        return { previousList, previousDetail, id };
      },
      onError: (_error, _id, variables, context) => {
        if (variables?.previousList) {
          context.client.setQueryData(['sensors', 'list'], variables.previousList);
        }
        if (variables?.previousDetail) {
          context.client.setQueryData(
            ['sensors', 'detail', variables.id],
            variables.previousDetail,
          );
        }
      },
      onSuccess: (sensor, _id, _variables, context) => {
        context.client.setQueryData<Sensor[]>(['sensors', 'list'], (current) =>
          current?.map((item) => (item.id === sensor.id ? { ...item, ...sensor } : item)),
        );
        context.client.setQueryData(['sensors', 'detail', sensor.id], sensor);
      },
    }),
  activate: () =>
    mutationOptions({
      mutationFn: (id: string) =>
        apiClient<Sensor>(`/api/sensors/${id}/activate`, { method: 'POST' }),
      onMutate: async (id, context) => {
        await context.client.cancelQueries({ queryKey: ['sensors'] });
        const previousList = context.client.getQueryData<Sensor[]>(['sensors', 'list']);
        const previousDetail = context.client.getQueryData<Sensor>(['sensors', 'detail', id]);

        context.client.setQueryData<Sensor[]>(['sensors', 'list'], (current) =>
          current?.map((sensor) => (sensor.id === id ? { ...sensor, disabledAt: null } : sensor)),
        );
        context.client.setQueryData<Sensor>(['sensors', 'detail', id], (current) =>
          current ? { ...current, disabledAt: null } : current,
        );

        return { previousList, previousDetail, id };
      },
      onError: (_error, _id, variables, context) => {
        if (variables?.previousList) {
          context.client.setQueryData(['sensors', 'list'], variables.previousList);
        }
        if (variables?.previousDetail) {
          context.client.setQueryData(
            ['sensors', 'detail', variables.id],
            variables.previousDetail,
          );
        }
      },
      onSuccess: (sensor, _id, _variables, context) => {
        context.client.setQueryData<Sensor[]>(['sensors', 'list'], (current) =>
          current?.map((item) => (item.id === sensor.id ? { ...item, ...sensor } : item)),
        );
        context.client.setQueryData(['sensors', 'detail', sensor.id], sensor);
      },
    }),
  latestTelemetry: (sensorId: string, enabled = true) =>
    queryOptions({
      queryKey: ['sensors', sensorId, 'telemetry', 'latest'] as const,
      queryFn: () => apiClient<TelemetryReading>(`/api/sensors/${sensorId}/telemetry/latest`),
      enabled: Boolean(sensorId) && enabled,
    }),
  telemetryHistory: (sensorId: string, hours = 1, maxPoints = 1000) =>
    queryOptions({
      queryKey: ['sensors', sensorId, 'telemetry', 'history', { hours, maxPoints }] as const,
      queryFn: async () => {
        const response = await apiClient<unknown>(
          `/api/sensors/${sensorId}/telemetry/history?hours=${hours}&maxPoints=${maxPoints}`,
        );

        return TelemetryHistoryResponseSchema.parse(response);
      },
      // Keep the previous period on screen while a newly selected one loads.
      placeholderData: keepPreviousData,
      enabled: Boolean(sensorId),
    }),
};
