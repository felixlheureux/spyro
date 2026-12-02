import { mutationOptions, queryOptions } from '@tanstack/react-query';
import { CallRecordSchema, CallRequestSchema, CallStartResponseSchema } from '@spyro/contracts';
import { apiClient } from './client';

export const callsApi = {
  history: () =>
    queryOptions({
      queryKey: ['calls', 'list'] as const,
      queryFn: async () => CallRecordSchema.array().parse(await apiClient<unknown>('/api/calls')),
    }),
  start: () =>
    mutationOptions({
      mutationKey: ['calls', 'start'] as const,
      // Each attempt is recorded: the operator retries explicitly.
      retry: false,
      mutationFn: async (number: string) => {
        const body = CallRequestSchema.parse({ number });
        const response = await apiClient<unknown>('/api/calls', {
          method: 'POST',
          body: JSON.stringify(body),
        });
        return CallStartResponseSchema.parse(response);
      },
      // A refused call is recorded too.
      onSettled: (_data, _error, _number, _result, context) =>
        context.client.invalidateQueries({ queryKey: ['calls'] }),
    }),
};
