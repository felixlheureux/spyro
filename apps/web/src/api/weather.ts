import { queryOptions } from '@tanstack/react-query';
import { CurrentRegionalWeatherSchema } from '@spyro/contracts';
import { apiClient } from './client';

export const weatherApi = {
  current: () =>
    queryOptions({
      queryKey: ['weather', 'current'] as const,
      queryFn: async () =>
        CurrentRegionalWeatherSchema.parse(await apiClient<unknown>('/api/weather/current')),
      refetchInterval: 30000,
    }),
};
