import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithClient } from '@/test/test-utils';
import { useAppStore } from '@/store/app-store';
import { DEFAULT_PREFERENCES, usePreferencesStore } from '@/store/preferences-store';
import { MonitoringPanel } from '../MonitoringPanel';

const sensors = [
  {
    id: '11111111-1111-1111-1111-111111111111',
    code: 'SN-01',
    location: { type: 'Point', coordinates: [-74.5, 46.2] },
    disabledAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];
const alerts = [
  {
    id: '22222222-2222-2222-2222-222222222222',
    sensorId: sensors[0]!.id,
    type: 'smoke_high',
    severity: 'critical',
    status: 'active',
    measuredValue: 160,
    referenceValue: null,
    firstDetectedAt: '2026-01-01T00:00:00.000Z',
    lastDetectedAt: '2026-01-01T00:00:00.000Z',
    acknowledgedAt: null,
    resolvedAt: null,
  },
];

describe('MonitoringPanel', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    usePreferencesStore.setState(DEFAULT_PREFERENCES);
    useAppStore.setState({
      selectedSensorId: null,
      selectedAlertId: null,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url: string) => ({
        ok: true,
        json: async () =>
          url.includes('/alerts')
            ? alerts
            : url.endsWith('/api/sensors')
              ? sensors
              : url.includes('/telemetry/history')
                ? {
                    from: '2026-01-01T00:00:00.000Z',
                    to: '2026-01-01T01:00:00.000Z',
                    items: [],
                    totalReadings: 0,
                    downsampled: false,
                  }
                : url.includes('/telemetry/latest')
                  ? { temperature: 20, battery: 90 }
                  : sensors[0],
      })),
    );
  });

  it('switches between the Sensors and Alerts tabs and remembers the choice', async () => {
    const user = userEvent.setup();
    renderWithClient(<MonitoringPanel />);

    expect(screen.getByRole('tab', { name: /sensors/i })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('region', { name: 'Sensors' })).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /alerts/i }));

    expect(screen.getByRole('tab', { name: /alerts/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('region', { name: 'Unresolved alerts' })).toBeInTheDocument();
    expect(usePreferencesStore.getState().panelTab).toBe('alerts');
  });

  it('shows counts on the tabs and the alert count in the page title', async () => {
    renderWithClient(<MonitoringPanel />);

    await waitFor(() =>
      expect(screen.getByRole('tab', { name: /alerts/i })).toHaveTextContent('1'),
    );
    expect(screen.getByRole('tab', { name: /sensors/i })).toHaveTextContent('1/1');
    expect(document.title).toBe('(1) Spyro — Monitoring');
  });

  it("lists a sensor's open alerts and opens one in the Alerts tab", async () => {
    const user = userEvent.setup();
    useAppStore.setState({ selectedSensorId: sensors[0]!.id });
    renderWithClient(<MonitoringPanel />);

    const details = await screen.findByRole('region', { name: 'Sensor details' });
    await user.click(await within(details).findByRole('button', { name: /Smoke detected/ }));

    expect(usePreferencesStore.getState().panelTab).toBe('alerts');
    expect(useAppStore.getState().selectedAlertId).toBe(alerts[0]!.id);
    expect(await screen.findByRole('region', { name: 'Alert details' })).toBeInTheDocument();
  });

  it('keeps the details closed after closing them, even across tab switches', async () => {
    const user = userEvent.setup();
    useAppStore.setState({ selectedSensorId: sensors[0]!.id });
    renderWithClient(<MonitoringPanel />);

    const details = await screen.findByRole('region', { name: 'Sensor details' });
    await user.click(within(details).getByRole('button', { name: 'Close details' }));

    expect(screen.queryByRole('region', { name: 'Sensor details' })).not.toBeInTheDocument();
    expect(useAppStore.getState().selectedSensorId).toBeNull();

    await user.click(screen.getByRole('tab', { name: /alerts/i }));
    await user.click(screen.getByRole('tab', { name: /sensors/i }));

    await screen.findByRole('region', { name: 'Sensors' });
    expect(screen.queryByRole('region', { name: 'Sensor details' })).not.toBeInTheDocument();
    expect(useAppStore.getState().selectedSensorId).toBeNull();
  });
});
