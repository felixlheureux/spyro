import { describe, expect, it, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { TopBar } from '../TopBar';
import { renderWithClient } from '@/test/test-utils';

describe('TopBar', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) =>
        Promise.resolve({
          ok: true,
          json: async () =>
            url.includes('/health')
              ? { status: 'ok' }
              : url.includes('/ready')
                ? { status: 'ready', database: 'connected' }
                : {
                    observedAt: '2026-10-28T18:30:00.000Z',
                    temperature: 23.85,
                    humidity: 43.5,
                    windSpeed: 6,
                    windDirection: 120,
                  },
        }),
      ),
    );
  });

  it('shows the product, the monitored area and the controls', async () => {
    renderWithClient(<TopBar />);

    expect(screen.getByRole('banner')).toHaveTextContent('SPYRO');
    expect(screen.getByAltText('Spyro')).toBeInTheDocument();
    expect(screen.getByText(/mont-tremblant sector zone · 5×5 km/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Current regional weather' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /switch to light theme/i })).toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'System status: operational' }),
      ).toBeInTheDocument();
    });
  });

  it('shows a live clock', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date(2026, 10, 25, 14, 32, 7));

    renderWithClient(<TopBar />);

    expect(screen.getByText('14:32:07')).toBeInTheDocument();
    vi.useRealTimers();
  });
});
