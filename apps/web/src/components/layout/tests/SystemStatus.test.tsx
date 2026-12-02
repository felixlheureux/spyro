import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithClient } from '@/test/test-utils';
import { SUBSYSTEM_INFO } from '@/config/subsystems';
import { DEFAULT_PREFERENCES, usePreferencesStore } from '@/store/preferences-store';
import { SystemStatus } from '../SystemStatus';

function stubServices({ api, database }: { api: boolean; database: boolean }) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation((url: string) => {
      if (url.includes('/health')) {
        return Promise.resolve(
          api
            ? { ok: true, json: async () => ({ status: 'ok' }) }
            : { ok: false, status: 503, json: async () => ({}) },
        );
      }
      return Promise.resolve(
        database
          ? { ok: true, json: async () => ({ status: 'ready', database: 'connected' }) }
          : { ok: false, status: 503, json: async () => ({}) },
      );
    }),
  );
}

describe('SystemStatus', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    usePreferencesStore.setState(DEFAULT_PREFERENCES);
  });

  it('shows services, subsystems and the product description when opened', async () => {
    stubServices({ api: true, database: true });
    const user = userEvent.setup();
    renderWithClient(<SystemStatus />);

    const chip = await screen.findByRole('button', { name: 'System status: operational' });
    expect(chip).toHaveTextContent('ONLINE');
    await user.click(chip);

    expect(screen.getByText('System')).toBeInTheDocument();
    expect(screen.getByText('Spyro — Monitoring Platform')).toBeInTheDocument();
    expect(screen.getByText(/realtime iot fleet/i)).toBeInTheDocument();
    expect(screen.getByText('ok')).toBeInTheDocument();
    expect(screen.getByText('connected')).toBeInTheDocument();
    SUBSYSTEM_INFO.forEach((subsystem) => {
      expect(screen.getByText(subsystem.name)).toBeInTheDocument();
      expect(screen.getByText(subsystem.badge)).toBeInTheDocument();
    });
    expect(screen.getByText('MapLibre GL')).toBeInTheDocument();
  });

  it('names the failing service in the bar', async () => {
    stubServices({ api: false, database: false });
    renderWithClient(<SystemStatus />);

    expect(
      await screen.findByRole('button', { name: 'System status: degraded' }),
    ).toHaveTextContent('API OFFLINE');
  });

  it('reports a disconnected database while the API is up', async () => {
    stubServices({ api: true, database: false });
    const user = userEvent.setup();
    renderWithClient(<SystemStatus />);

    const trigger = await screen.findByRole('button', { name: 'System status: degraded' });
    expect(trigger).toHaveTextContent('DB DISCONNECTED');

    await user.click(trigger);
    expect(screen.getByText('Disconnected')).toBeInTheDocument();
  });

  it('resets layout preferences', async () => {
    stubServices({ api: true, database: true });
    usePreferencesStore.setState({ theme: 'light' });
    const user = userEvent.setup();
    renderWithClient(<SystemStatus />);

    await user.click(await screen.findByRole('button', { name: 'System status: operational' }));
    await user.click(screen.getByRole('button', { name: 'Reset layout preferences' }));

    expect(usePreferencesStore.getState().theme).toBe('dark');
  });
});
