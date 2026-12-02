import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Alert } from '@spyro/contracts';
import { useAppStore } from '@/store/app-store';
import { AlertList } from '../AlertList';
import { DEFAULT_PREFERENCES, usePreferencesStore } from '@/store/preferences-store';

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
    lastDetectedAt: '2026-11-18T10:00:00.000Z',
    acknowledgedAt: null,
    resolvedAt: null,
    ...overrides,
  };
}

const sensors = [
  { id: 's1', code: 'S-001', disabledAt: null },
  { id: 's2', code: 'S-002', disabledAt: null },
  { id: 's3', code: 'S-003', disabledAt: null },
];

let alerts: Alert[] = [];
let resolveFails = false;
let resolvedSelections: string[][] = [];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  alerts = [];
  resolveFails = false;
  resolvedSelections = [];
  useAppStore.setState({ selectedAlertId: null, hoveredSensorId: null });
  usePreferencesStore.setState(DEFAULT_PREFERENCES);

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/alerts/resolve')) {
        if (resolveFails) return json({ error: { code: 'INTERNAL_ERROR' } }, 500);
        const { alertIds } = JSON.parse(String(init?.body)) as { alertIds: string[] };
        resolvedSelections.push(alertIds);
        alerts = alerts.filter((alert) => !alertIds.includes(alert.id));
        return json({ updatedCount: alertIds.length });
      }
      if (url.includes('/resolve')) {
        if (resolveFails) return json({ error: { code: 'ALERT_NOT_FOUND' } }, 404);
        const id = url.split('/').at(-2);
        alerts = alerts.filter((alert) => alert.id !== id);
        return json({});
      }
      if (url.includes('/api/alerts')) return json(alerts);
      if (url.includes('/api/sensors')) return json(sensors);
      return json({});
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderWithQueries(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

async function renderList() {
  renderWithQueries(<AlertList />);
  await screen.findByRole('region', { name: 'Unresolved alerts' });
}

// Alert rows, in display order, across sensor groups.
async function alertRows() {
  const groups = await screen.findByRole('list', { name: 'Alerts by sensor' });
  return within(groups)
    .getAllByRole('list')
    .flatMap((list) => within(list).getAllByRole('listitem'));
}

describe('AlertList', () => {
  it('lists the most recent alert first and marks new alerts', async () => {
    alerts = [
      makeAlert({ id: 'a1', severity: 'critical', status: 'acknowledged' }),
      makeAlert({
        id: 'a2',
        sensorId: 's2',
        severity: 'info',
        lastDetectedAt: '2026-11-18T12:00:00.000Z',
      }),
    ];
    await renderList();

    const items = await alertRows();
    expect(items[0].textContent).toMatch(/info/i);
    expect(items[1].textContent).toMatch(/critical/i);
    expect(within(items[0]).getByText('New')).toBeDefined();
    expect(within(items[1]).queryByText('New')).toBeNull();
  });

  it('groups alerts by sensor', async () => {
    alerts = [
      makeAlert({ id: 'a1', type: 'temperature_rise', severity: 'warning' }),
      makeAlert({ id: 'a2', type: 'smoke_high', severity: 'critical' }),
      makeAlert({ id: 'a3', sensorId: 's2' }),
    ];
    await renderList();

    expect(await screen.findByRole('list', { name: 'Alerts for S-001' })).toBeDefined();
    expect(
      within(screen.getByRole('list', { name: 'Alerts for S-001' })).getAllByRole('listitem'),
    ).toHaveLength(2);
    expect(
      within(screen.getByRole('list', { name: 'Alerts for S-002' })).getAllByRole('listitem'),
    ).toHaveLength(1);
  });

  it('sorts by severity when chosen and remembers it', async () => {
    alerts = [
      makeAlert({ id: 'a1', severity: 'info', lastDetectedAt: '2026-11-18T12:00:00.000Z' }),
      makeAlert({ id: 'a2', sensorId: 's2', severity: 'critical' }),
      makeAlert({ id: 'a3', sensorId: 's3', severity: 'warning' }),
    ];
    await renderList();
    await alertRows();

    fireEvent.click(screen.getByRole('button', { name: 'Severity' }));
    const items = await alertRows();
    expect(items[0].textContent).toMatch(/critical/i);
    expect(items[1].textContent).toMatch(/warning/i);
    expect(items[2].textContent).toMatch(/info/i);
    expect(usePreferencesStore.getState().alertSort).toBe('severity');
  });

  it('filters alerts by type and remembers it', async () => {
    alerts = [
      makeAlert({ id: 'a1', type: 'temperature_rise', sensorId: 's1' }),
      makeAlert({ id: 'a2', type: 'smoke_high', sensorId: 's2' }),
    ];
    await renderList();
    await alertRows();

    fireEvent.click(screen.getByRole('button', { name: 'Smoke' }));
    const items = await alertRows();
    expect(items).toHaveLength(1);
    expect(screen.getByRole('list', { name: 'Alerts for S-002' })).toBeDefined();
    expect(usePreferencesStore.getState().alertTypeFilter).toBe('smoke_high');

    fireEvent.click(screen.getByRole('button', { name: 'Humidity' }));
    expect(screen.getByText('No alerts match this filter.')).toBeDefined();
  });

  it('shows a message when there is no alert', async () => {
    await renderList();
    expect(await screen.findByText(/No alerts in progress\./)).toBeDefined();
  });

  it('selects the alert when it is clicked', async () => {
    alerts = [makeAlert({ id: 'a1' })];
    await renderList();

    fireEvent.click(await screen.findByRole('button', { name: /Temperature rise/ }));
    expect(useAppStore.getState().selectedAlertId).toBe('a1');
  });

  it('highlights the sensor of a hovered group on the map', async () => {
    alerts = [makeAlert({ id: 'a1' })];
    await renderList();

    const group = (await screen.findByRole('list', { name: 'Alerts for S-001' })).closest('li')!;
    fireEvent.mouseEnter(group);
    expect(useAppStore.getState().hoveredSensorId).toBe('s1');
    fireEvent.mouseLeave(group);
    expect(useAppStore.getState().hoveredSensorId).toBeNull();
  });

  it('removes the alert after it is resolved', async () => {
    alerts = [makeAlert({ id: 'a1' })];
    await renderList();

    fireEvent.click(await screen.findByRole('button', { name: 'Resolve' }));
    await waitFor(() => expect(screen.queryByText(/S-001/)).toBeNull());
    expect(await screen.findByText(/No alerts in progress\./)).toBeDefined();
  });

  it('keeps the alert and shows an error if resolving fails', async () => {
    alerts = [makeAlert({ id: 'a1' })];
    resolveFails = true;
    await renderList();

    fireEvent.click(await screen.findByRole('button', { name: 'Resolve' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Could not resolve this alert.');
    expect(screen.getByText(/S-001/)).toBeDefined();
  });

  it('resolves every alert after confirmation', async () => {
    alerts = [makeAlert({ id: 'a1' }), makeAlert({ id: 'a2', sensorId: 's2' })];
    await renderList();

    fireEvent.click(await screen.findByRole('button', { name: 'More alert actions' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Resolve all alerts' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Resolve 2 alerts?')).toBeDefined();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Resolve 2 alerts' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(resolvedSelections).toEqual([['a1', 'a2']]);
    expect(await screen.findByText(/No alerts in progress\./)).toBeDefined();
  });

  it('resolves only the alerts shown by the filter', async () => {
    alerts = [
      makeAlert({ id: 'a1', type: 'smoke_high' }),
      makeAlert({ id: 'a2', sensorId: 's2', type: 'humidity_drop' }),
    ];
    usePreferencesStore.setState({ alertTypeFilter: 'smoke_high' });
    await renderList();

    fireEvent.click(await screen.findByRole('button', { name: 'More alert actions' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Resolve shown alerts' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/Alerts hidden by the filter stay open\./)).toBeDefined();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Resolve 1 alert' }));

    await waitFor(() => expect(resolvedSelections).toEqual([['a1']]));
  });

  it('keeps the dialog open with an error if resolving every alert fails', async () => {
    alerts = [makeAlert({ id: 'a1' })];
    resolveFails = true;
    await renderList();

    fireEvent.click(await screen.findByRole('button', { name: 'More alert actions' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Resolve all alerts' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Resolve 1 alert' }));

    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      'Could not resolve these alerts.',
    );
  });

  it('offers no bulk action without a shown alert', async () => {
    await renderList();

    expect(screen.queryByRole('button', { name: 'More alert actions' })).toBeNull();
  });
});
