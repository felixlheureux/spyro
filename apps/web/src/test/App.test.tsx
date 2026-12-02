import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import App from '../App';
import { useAppStore } from '../store/app-store';
import { DEFAULT_PREFERENCES, usePreferencesStore } from '../store/preferences-store';

const currentWeather = {
  observedAt: '2026-10-28T18:30:00.000Z',
  temperature: 23.85,
  humidity: 43.5,
  windSpeed: 6,
  windDirection: 120,
};

describe('App Integration', () => {
  beforeEach(() => {
    useAppStore.setState({
      selectedSensorId: null,
      activeFireSimulationId: null,
      activeFireIgnitionCellId: null,
    });
    usePreferencesStore.setState(DEFAULT_PREFERENCES);
    vi.restoreAllMocks();
  });

  it('renders the top bar', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.endsWith('/fires/current')) {
          return Promise.resolve({ ok: true, json: async () => ({ status: 'idle' }) });
        }
        if (url.includes('/health')) {
          return Promise.resolve({
            ok: true,
            json: async () => ({ status: 'ok' }),
          });
        }
        if (url.includes('/ready')) {
          return Promise.resolve({
            ok: true,
            json: async () => ({ status: 'ready', database: 'connected' }),
          });
        }
        if (url.includes('/weather/current')) {
          return Promise.resolve({ ok: true, json: async () => currentWeather });
        }
        if (url.includes('/sensors') || url.includes('/alerts')) {
          return Promise.resolve({
            ok: true,
            json: async () => [],
          });
        }
        return Promise.resolve({
          ok: true,
          json: async () => ({}),
        });
      }),
    );

    render(<App />);

    expect(screen.getByRole('banner')).toHaveTextContent('SPYRO');
    expect(screen.getAllByText(/mont-tremblant/i).length).toBeGreaterThan(0);

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'System status: operational' }),
      ).toBeInTheDocument();
    });
  });

  it('toggles map layers and collapses the Layers panel', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) =>
        Promise.resolve({
          ok: true,
          json: async () =>
            url.endsWith('/fires/current')
              ? { status: 'idle' }
              : url.includes('/weather/current')
                ? currentWeather
                : [],
        }),
      ),
    );

    render(<App />);

    const legend = screen.getByRole('group', { name: 'Map layers' });
    fireEvent.click(within(legend).getByRole('checkbox', { name: 'Sensors' }));
    expect(usePreferencesStore.getState().layers.sensors).toBe(false);

    fireEvent.click(within(legend).getByRole('checkbox', { name: '5×5 km Zone' }));
    expect(usePreferencesStore.getState().layers.zone).toBe(false);

    fireEvent.click(within(legend).getByRole('button', { name: 'Collapse layers' }));
    expect(usePreferencesStore.getState().legendOpen).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /layers/i }));
    expect(usePreferencesStore.getState().legendOpen).toBe(true);
  });
});
