import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, screen, waitFor, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SensorDetails } from '../SensorDetails';
import { renderWithClient } from '../../../test/test-utils';
import { useAppStore } from '../../../store/app-store';

// Like the panel: details are shown while a sensor is selected.
function SelectedSensorDetails() {
  const sensorId = useAppStore((state) => state.selectedSensorId);
  return sensorId ? (
    <SensorDetails
      sensorId={sensorId}
      onClose={() => useAppStore.getState().setSelectedSensorId(null)}
    />
  ) : null;
}

describe('SensorDetails Component', () => {
  const sensorId = '33333333-3333-3333-3333-333333333333';

  const mockSensor = {
    id: sensorId,
    code: 'SN-MONT-01',
    location: { type: 'Point', coordinates: [-74.5, 46.2] },
    disabledAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const mockTelemetry = {
    id: 'tel-1',
    sensorId,
    observedAt: new Date().toISOString(),
    temperature: 27.8,
    humidity: 32.1,
    windSpeed: 14.5,
    windDirection: 210.12300000000005,
    smoke: 0.05,
    battery: 85,
    createdAt: new Date().toISOString(),
  };

  beforeEach(() => {
    useAppStore.setState({ selectedSensorId: sensorId });
    vi.restoreAllMocks();
  });

  it('renders sensor details and telemetry values', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes('/api/alerts')) return Promise.resolve({ ok: true, json: async () => [] });
        if (url.includes('/telemetry/latest')) {
          return Promise.resolve({
            ok: true,
            json: async () => mockTelemetry,
          });
        }
        return Promise.resolve({
          ok: true,
          json: async () => mockSensor,
        });
      }),
    );

    renderWithClient(<SelectedSensorDetails />);

    await waitFor(() => {
      expect(screen.getByText('SN-MONT-01')).toBeInTheDocument();
      expect(screen.getByText('27.8°C')).toBeInTheDocument();
      expect(screen.getByText('32.1%')).toBeInTheDocument();
      expect(screen.getByText('210.12°')).toBeInTheDocument();
      expect(screen.getByText('85%')).toBeInTheDocument();
      expect(screen.getByText('Smoke (PM2.5)')).toBeInTheDocument();
      expect(screen.getByText('0.050 µg/m³')).toBeInTheDocument();
    });
  });

  it('closes detail view when close button is clicked', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes('/api/alerts')) return Promise.resolve({ ok: true, json: async () => [] });
        if (url.includes('/telemetry/latest')) {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              id: 'tel-1',
              sensorId,
              temperature: 25.0,
              humidity: 40.0,
              battery: 90,
            }),
          });
        }
        return Promise.resolve({
          ok: true,
          json: async () => ({
            id: sensorId,
            code: 'SN-MONT-01',
            location: { type: 'Point', coordinates: [-74.5, 46.2] },
            disabledAt: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          }),
        });
      }),
    );

    renderWithClient(<SelectedSensorDetails />);

    await waitFor(() => {
      expect(screen.getByText('SN-MONT-01')).toBeInTheDocument();
    });

    const closeBtn = screen.getByRole('button', { name: /close details/i });
    fireEvent.click(closeBtn);

    expect(useAppStore.getState().selectedSensorId).toBeNull();
  });

  it('shows the latest telemetry of an inactive sensor, which keeps reporting', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url: string) => ({
        ok: true,
        json: async () =>
          url.includes('/api/alerts')
            ? []
            : url.includes('/telemetry/latest')
              ? mockTelemetry
              : { ...mockSensor, disabledAt: '2026-01-01T00:00:00.000Z' },
      })),
    );

    renderWithClient(<SelectedSensorDetails />);

    expect(await screen.findByText('27.8°C')).toBeInTheDocument();
    expect(
      screen.getByText(/telemetry continues to be received while inactive/i),
    ).toBeInTheDocument();
    expect(screen.queryByText('No telemetry recorded yet')).not.toBeInTheDocument();
  });

  it('refreshes telemetry automatically every second', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });

    let latestRequests = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/api/alerts')) return Promise.resolve({ ok: true, json: async () => [] });
        if (url.includes('/telemetry/latest')) {
          latestRequests += 1;

          const reading = {
            ...mockTelemetry,
            temperature: latestRequests === 1 ? 27.8 : 28.6,
          };

          return Promise.resolve({
            ok: true,
            json: async () => reading,
          });
        }

        return Promise.resolve({
          ok: true,
          json: async () => mockSensor,
        });
      }),
    );

    const { unmount } = renderWithClient(<SelectedSensorDetails />);

    try {
      expect(await screen.findByText('27.8°C')).toBeVisible();
      expect(latestRequests).toBe(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });

      expect(await screen.findByText('28.6°C')).toBeVisible();
      expect(screen.queryByText('27.8°C')).not.toBeInTheDocument();
      expect(latestRequests).toBe(2);
    } finally {
      unmount();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it('stops refreshing telemetry when the detail view is closed', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });

    let latestRequests = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/api/alerts')) return Promise.resolve({ ok: true, json: async () => [] });
        if (url.includes('/telemetry/latest')) {
          latestRequests += 1;

          return Promise.resolve({
            ok: true,
            json: async () => ({ ...mockTelemetry }),
          });
        }

        return Promise.resolve({
          ok: true,
          json: async () => mockSensor,
        });
      }),
    );

    const { unmount } = renderWithClient(<SelectedSensorDetails />);

    try {
      expect(await screen.findByText('27.8°C')).toBeVisible();
      expect(latestRequests).toBe(1);

      fireEvent.click(screen.getByRole('button', { name: /close details/i }));

      expect(useAppStore.getState().selectedSensorId).toBeNull();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });

      expect(latestRequests).toBe(1);
    } finally {
      unmount();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});

describe('SensorDetails actions', () => {
  const sensorId = '44444444-4444-4444-4444-444444444444';
  const activeSensor = {
    id: sensorId,
    code: 'SN-ACT-01',
    location: { type: 'Point', coordinates: [-74.5, 46.2] },
    disabledAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  const inactiveSensor = { ...activeSensor, disabledAt: '2026-01-01T00:00:00.000Z' };

  function stubSensorApi(initial: typeof activeSensor, { failCommands = false } = {}) {
    let current = initial;
    const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes('/api/alerts')) return Promise.resolve({ ok: true, json: async () => [] });
      if (init?.method === 'POST') {
        if (failCommands) {
          return {
            ok: false,
            status: 500,
            json: async () => ({ error: { code: 'INTERNAL_ERROR', message: 'failed' } }),
          };
        }
        current = {
          ...current,
          disabledAt: url.endsWith('/deactivate') ? '2026-10-26T20:00:00.000Z' : null,
        };
        return { ok: true, json: async () => current };
      }
      if (url.includes('/telemetry/history')) {
        return {
          ok: true,
          json: async () => ({
            from: '2026-01-01T00:00:00.000Z',
            to: '2026-01-01T01:00:00.000Z',
            items: [],
            totalReadings: 0,
            downsampled: false,
          }),
        };
      }
      if (url.includes('/telemetry/latest')) {
        return { ok: true, json: async () => ({ sensorId, temperature: 20, battery: 90 }) };
      }
      return { ok: true, json: async () => current };
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  // hidden: the open dialog marks the rest of the page as hidden from assistive technology.
  const header = () => screen.getByRole('region', { name: 'Sensor details', hidden: true });

  beforeEach(() => {
    useAppStore.setState({ selectedSensorId: sensorId, sensorFocusRequest: null });
    vi.restoreAllMocks();
  });

  it('deactivates from the actions menu after confirmation', async () => {
    const user = userEvent.setup();
    const fetchMock = stubSensorApi(activeSensor);
    renderWithClient(<SelectedSensorDetails />);

    await user.click(await screen.findByRole('button', { name: 'More sensor actions' }));
    await user.click(screen.getByRole('button', { name: 'Deactivate sensor' }));

    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('Deactivate SN-ACT-01?');
    expect(fetchMock).not.toHaveBeenCalledWith(
      `/api/sensors/${sensorId}/deactivate`,
      expect.anything(),
    );

    await user.click(within(dialog).getByRole('button', { name: 'Deactivate sensor' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/sensors/${sensorId}/deactivate`,
      expect.objectContaining({ method: 'POST' }),
    );
    expect(within(header()).getByText('inactive')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Activate sensor' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'More sensor actions' })).not.toBeInTheDocument();
  });

  it('does not deactivate when the confirmation is cancelled', async () => {
    const user = userEvent.setup();
    const fetchMock = stubSensorApi(activeSensor);
    renderWithClient(<SelectedSensorDetails />);

    await user.click(await screen.findByRole('button', { name: 'More sensor actions' }));
    await user.click(screen.getByRole('button', { name: 'Deactivate sensor' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      `/api/sensors/${sensorId}/deactivate`,
      expect.anything(),
    );
    expect(within(header()).getByText('active')).toBeInTheDocument();
  });

  it('keeps the sensor active and explains a failed deactivation', async () => {
    const user = userEvent.setup();
    stubSensorApi(activeSensor, { failCommands: true });
    renderWithClient(<SelectedSensorDetails />);

    await user.click(await screen.findByRole('button', { name: 'More sensor actions' }));
    await user.click(screen.getByRole('button', { name: 'Deactivate sensor' }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Deactivate sensor' }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('Deactivation failed');
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    await waitFor(() => expect(within(header()).getByText('active')).toBeInTheDocument());
  });

  it('reactivates an inactive sensor from its banner', async () => {
    const user = userEvent.setup();
    const fetchMock = stubSensorApi(inactiveSensor);
    renderWithClient(<SelectedSensorDetails />);

    expect(
      await screen.findByText(/telemetry continues to be received while inactive/i),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Activate sensor' }));

    await waitFor(() => expect(within(header()).getByText('active')).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/sensors/${sensorId}/activate`,
      expect.objectContaining({ method: 'POST' }),
    );
    expect(screen.queryByRole('button', { name: 'Activate sensor' })).not.toBeInTheDocument();
  });

  it('keeps the sensor inactive and explains a failed activation', async () => {
    const user = userEvent.setup();
    stubSensorApi(inactiveSensor, { failCommands: true });
    renderWithClient(<SelectedSensorDetails />);

    await user.click(await screen.findByRole('button', { name: 'Activate sensor' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Activation failed');
    expect(within(header()).getByText('inactive')).toBeInTheDocument();
  });

  it('closes with Esc, but not while a dialog on top of it is open', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    stubSensorApi(activeSensor);
    renderWithClient(<SensorDetails sensorId={sensorId} onClose={onClose} />);

    await user.click(await screen.findByRole('button', { name: 'More sensor actions' }));
    await user.click(screen.getByRole('button', { name: 'Deactivate sensor' }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('asks the map to centre on the sensor', async () => {
    const user = userEvent.setup();
    stubSensorApi(activeSensor);
    renderWithClient(<SelectedSensorDetails />);

    await user.click(await screen.findByRole('button', { name: 'Locate on map' }));

    expect(useAppStore.getState().sensorFocusRequest).toMatchObject({ sensorId });
  });
});
