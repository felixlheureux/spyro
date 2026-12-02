import { queryOptions } from '@tanstack/react-query';
import { apiClient } from './client';

export interface HealthResponse {
  status: string;
  timestamp: string;
}

export interface ReadyResponse {
  status: string;
  database: string;
  timestamp: string;
}

export const healthApi = {
  get: () =>
    queryOptions({
      queryKey: ['health'] as const,
      queryFn: () => apiClient<HealthResponse>('/api/health'),
    }),
  ready: () =>
    queryOptions({
      queryKey: ['ready'] as const,
      queryFn: () => apiClient<ReadyResponse>('/api/ready'),
    }),
};
