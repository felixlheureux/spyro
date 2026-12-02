import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Alert } from '@spyro/contracts';
import { useAppStore } from '@/store/app-store';
import { AlertsTab } from '../AlertsTab';
import { DEFAULT_PREFERENCES, usePreferencesStore } from '@/store/preferences-store';
import { alertDescription, alertTitle } from '../alert-text';

function makeAlert(overrides: Partial<Alert>): Alert {
  return {
    id: 'a1',
    sensorId: 's1',
    type: 'temperature_rise',
    severity: 'warning',
    status: 'active',
    measuredValue: 40,
    referenceValue: 25,
    firstDetectedAt: '2026-11-18T10:00:00.000Z',
    lastDetectedAt: '2026-11-18T10:05:00.000Z',
    acknowledgedAt: null,
    resolvedAt: null,
    ...overrides,
  };
}

const sensor = {
  id: 's1',
  code: 'S-001',
  location: { type: 'Point', coordinates: [-74.5, 46.2] },
  disabledAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
const sensors = [sensor];
const emptyHistory = {
  from: '2026-11-18T09:00:00.000Z',
  to: '2026-11-18T10:00:00.000Z',
  items: [
    {
      // History items follow the contract, which requires a UUID.
      sensorId: '550e8400-e29b-41d4-a716-446655440000',
      observedAt: '2026-11-18T09:30:00.000Z',
      temperature: 30,
      humidity: 40,
      windSpeed: 5,
      windDirection: 90,
      smoke: 1,
      battery: 90,
    },
  ],
  totalReadings: 1,
  downsampled: false,
};
let alerts: Alert[] = [];
let listFails = false;
let resolveFails = false;
let fetchMock: ReturnType<typeof vi.fn>;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const acknowledgeCalls = () =>
  fetchMock.mock.calls.filter(([input]) => String(input).includes('/acknowledge'));

beforeEach(() => {
  alerts = [];
  listFails = false;
  resolveFails = false;
  useAppStore.setState({ selectedAlertId: null, selectedSensorId: null });
  usePreferencesStore.setState(DEFAULT_PREFERENCES);
  fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/acknowledge')) return json({});
    if (url.includes('/resolve')) {
      if (resolveFails) return json({ error: { code: 'ALERT_NOT_FOUND' } }, 404);
      alerts = alerts.filter((alert) => !url.includes(alert.id));
      return json({});
    }
    if (url.includes('/api/alerts')) {
      return listFails ? json({ error: { code: 'INTERNAL_ERROR' } }, 500) : json(alerts);
    }
    if (url.includes('/telemetry/history')) return json(emptyHistory);
    if (url.includes('/telemetry/latest')) return json({ temperature: 30, battery: 90 });
    if (url.endsWith('/api/sensors/s1')) return json(sensor);
    if (url.includes('/api/sensors')) return json(sensors);
    return json({});
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderTab() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AlertsTab />
    </QueryClientProvider>,
  );
}

const details = () => screen.findByRole('region', { name: 'Alert details' });

describe('AlertsTab', () => {
  it('shows the selected alert pinned on its sensor details', async () => {
    const alert = makeAlert({});
    alerts = [alert];
    useAppStore.setState({ selectedAlertId: 'a1' });
    renderTab();

    const pinned = await details();
    expect(within(pinned).getByText(alertTitle(alert))).toBeDefined();
    expect(within(pinned).getByText(alertDescription(alert))).toBeDefined();
    expect(
      within(pinned).getByText(new Date(alert.firstDetectedAt).toLocaleString()),
    ).toBeDefined();
    expect(within(pinned).getByText(new Date(alert.lastDetectedAt).toLocaleString())).toBeDefined();
    // The sensor's own details come with it.
    expect(await screen.findByRole('heading', { name: 'S-001' })).toBeDefined();
  });

  it('opens the history on the alert measurement with its reference average', async () => {
    alerts = [makeAlert({ type: 'temperature_rise', referenceValue: 25 })];
    useAppStore.setState({ selectedAlertId: 'a1' });
    renderTab();

    // Alert, then sensor, then history: allow for the chained loads.
    expect(
      await screen.findByRole('tab', { name: 'Temperature', selected: true }, { timeout: 3000 }),
    ).toBeDefined();
    expect(await screen.findByText(/5-min average at detection: 25\.0 °C/)).toBeDefined();
  });

  it('clears the selection when it is closed', async () => {
    alerts = [makeAlert({})];
    useAppStore.setState({ selectedAlertId: 'a1' });
    renderTab();

    await details();
    fireEvent.click(await screen.findByRole('button', { name: 'Close details' }));
    await waitFor(() => expect(useAppStore.getState().selectedAlertId).toBeNull());
  });

  it('closes when the alert is no longer in the list', async () => {
    alerts = [];
    useAppStore.setState({ selectedAlertId: 'a1' });
    renderTab();

    await waitFor(() => expect(useAppStore.getState().selectedAlertId).toBeNull());
    expect(screen.queryByRole('region', { name: 'Alert details' })).toBeNull();
  });

  it('acknowledges an active alert when its details are opened', async () => {
    alerts = [makeAlert({ status: 'active' })];
    useAppStore.setState({ selectedAlertId: 'a1' });
    renderTab();

    await details();
    await waitFor(() => expect(acknowledgeCalls()).toHaveLength(1));
    expect(String(acknowledgeCalls()[0][0])).toContain('/api/alerts/a1/acknowledge');
  });

  it('does not acknowledge an alert already seen', async () => {
    alerts = [makeAlert({ status: 'acknowledged' })];
    useAppStore.setState({ selectedAlertId: 'a1' });
    renderTab();

    await details();
    expect(acknowledgeCalls()).toHaveLength(0);
  });

  it('warns when the alert can no longer be refreshed', async () => {
    alerts = [makeAlert({ status: 'acknowledged' })];
    useAppStore.setState({ selectedAlertId: 'a1' });
    renderTab();

    await details();
    listFails = true;

    expect(
      await screen.findByText(
        'Could not refresh this alert. Showing the last known details.',
        {},
        { timeout: 3000 },
      ),
    ).toBeDefined();
    expect(screen.getByRole('region', { name: 'Alert details' })).toBeDefined();
  });

  it('shows when the alert was seen', async () => {
    alerts = [
      makeAlert({
        status: 'acknowledged',
        acknowledgedAt: '2026-11-18T10:06:00.000Z',
      }),
    ];
    useAppStore.setState({ selectedAlertId: 'a1' });
    renderTab();

    const pinned = await details();
    const seenAt = new Date('2026-11-18T10:06:00.000Z').toLocaleTimeString();
    expect(within(pinned).getByText(`Seen at ${seenAt}`)).toBeDefined();
  });

  it('resolves the alert and closes the details', async () => {
    alerts = [makeAlert({ status: 'acknowledged' })];
    useAppStore.setState({ selectedAlertId: 'a1' });
    renderTab();

    fireEvent.click(within(await details()).getByRole('button', { name: 'Resolve' }));
    await waitFor(() => expect(useAppStore.getState().selectedAlertId).toBeNull());
    expect(screen.queryByRole('region', { name: 'Alert details' })).toBeNull();
  });

  it('keeps the details open and warns if resolving fails', async () => {
    alerts = [makeAlert({ status: 'acknowledged' })];
    resolveFails = true;
    useAppStore.setState({ selectedAlertId: 'a1' });
    renderTab();

    fireEvent.click(within(await details()).getByRole('button', { name: 'Resolve' }));
    expect(await screen.findByText('Could not resolve this alert.')).toBeDefined();
    expect(screen.getByRole('region', { name: 'Alert details' })).toBeDefined();
  });

  it('switches to the Alerts tab when an alert is opened from elsewhere', () => {
    usePreferencesStore.setState({ panelTab: 'sensors' });

    useAppStore.getState().setSelectedAlertId('a1');

    expect(usePreferencesStore.getState().panelTab).toBe('alerts');
  });

  it('shows a sensor picked on the map without switching tabs, and closes the opened alert', async () => {
    alerts = [makeAlert({})];
    usePreferencesStore.setState({ panelTab: 'alerts' });
    useAppStore.setState({ selectedAlertId: 'a1' });
    renderTab();
    await details();

    act(() => useAppStore.getState().setSelectedSensorId('s1'));

    await waitFor(() => expect(screen.queryByRole('region', { name: 'Alert details' })).toBeNull());
    expect(await screen.findByRole('region', { name: 'Sensor details' })).toBeDefined();
    expect(useAppStore.getState().selectedAlertId).toBeNull();
    expect(usePreferencesStore.getState().panelTab).toBe('alerts');
  });
});
