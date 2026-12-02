import { mutationOptions, queryOptions } from '@tanstack/react-query';
import type { Alert, AlertSelectionResult } from '@spyro/contracts';
import { apiClient } from './client';

export const alertsApi = {
  list: () =>
    queryOptions({
      queryKey: ['alerts', 'list'] as const,
      queryFn: () => apiClient<Alert[]>('/api/alerts'),
      // Alerts are polled every second wherever they are shown.
      refetchInterval: 1000,
    }),
  acknowledge: () =>
    mutationOptions({
      mutationFn: (id: string) =>
        apiClient<Alert>(`/api/alerts/${id}/acknowledge`, { method: 'POST' }),
      onSuccess: (_alert, _id, _result, context) =>
        context.client.invalidateQueries({ queryKey: ['alerts'] }),
    }),
  resolve: () =>
    mutationOptions({
      mutationFn: (id: string) => apiClient<Alert>(`/api/alerts/${id}/resolve`, { method: 'POST' }),
      onSuccess: (_alert, _id, _result, context) =>
        context.client.invalidateQueries({ queryKey: ['alerts'] }),
    }),
  acknowledgeMany: () =>
    mutationOptions({
      mutationFn: (alertIds: string[]) =>
        apiClient<AlertSelectionResult>('/api/alerts/acknowledge', {
          method: 'POST',
          body: JSON.stringify({ alertIds }),
        }),
      onSuccess: (_result, _ids, _context, context) =>
        context.client.invalidateQueries({ queryKey: ['alerts'] }),
    }),
  resolveMany: () =>
    mutationOptions({
      mutationFn: (alertIds: string[]) =>
        apiClient<AlertSelectionResult>('/api/alerts/resolve', {
          method: 'POST',
          body: JSON.stringify({ alertIds }),
        }),
      onSuccess: (_result, _ids, _context, context) =>
        context.client.invalidateQueries({ queryKey: ['alerts'] }),
    }),
};
