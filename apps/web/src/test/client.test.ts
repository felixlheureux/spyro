import { describe, expect, it, vi, beforeEach } from 'vitest';
import { apiClient, ApiError } from '../api/client';

describe('Frontend apiClient & ApiError', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('returns parsed json on successful response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ status: 'ok' }),
      }),
    );

    const data = await apiClient<{ status: string }>('/api/health');
    expect(data).toEqual({ status: 'ok' });
  });

  it('throws ApiError with structured error response on 4xx/5xx', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        json: async () => ({
          error: {
            code: 'SENSOR_NOT_FOUND',
            message: 'Sensor not found',
            details: { id: '123' },
          },
        }),
      }),
    );

    await expect(apiClient('/api/sensors/123')).rejects.toThrow(ApiError);

    try {
      await apiClient('/api/sensors/123');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      const apiErr = err as ApiError;
      expect(apiErr.code).toBe('SENSOR_NOT_FOUND');
      expect(apiErr.status).toBe(404);
      expect(apiErr.details).toEqual({ id: '123' });
    }
  });

  it('throws generic ApiError if response is not valid json', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 502,
        json: async () => {
          throw new Error('Not JSON');
        },
      }),
    );

    await expect(apiClient('/api/bad')).rejects.toThrow();

    try {
      await apiClient('/api/bad');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).status).toBe(502);
      expect((err as ApiError).code).toBe('HTTP_ERROR');
    }
  });
});
