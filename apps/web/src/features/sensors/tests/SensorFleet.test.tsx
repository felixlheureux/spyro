import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Alert, Sensor } from '@spyro/contracts';
import { SensorFleet } from '../SensorFleet';
import { renderWithClient } from '../../../test/test-utils';
import { useAppStore } from '../../../store/app-store';
import { DEFAULT_PREFERENCES, usePreferencesStore } from '../../../store/preferences-store';

const ids = [
  '11111111-1111-1111-1111-111111111111',
  '22222222-2222-2222-2222-222222222222',
  '33333333-3333-3333-3333-333333333333',
] as const;

function sensor(index: number, overrides: Partial<Sensor> = {}): Sensor {
  return {
    id: ids[index]!,
    code: `SN-TEST-0${index + 1}`,
    location: { type: 'Point', coordinates: [-74.5 - index / 100, 46.2] },
    disabledAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function alert(sensorId: string, overrides: Partial<Alert> = {}): Alert {
  return {
    id: crypto.randomUUID(),
    sensorId,
    type: 'temperature_rise',
    severity: 'warning',
    status: 'active',
    measuredValue: 30,
    referenceValue: 20,
    firstDetectedAt: '2026-01-01T00:00:00.000Z',
    lastDetectedAt: '2026-01-01T00:00:00.000Z',
    acknowledgedAt: null,
    resolvedAt: null,
    ...overrides,
  };
}

const fleet = [sensor(0), sensor(1, { disabledAt: '2026-01-01T00:00:00.000Z' }), sensor(2)];

function stubApi(sensors: Sensor[], alerts: Alert[] = []) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(async (url: string) => ({
      ok: true,
      json: async () => (url.includes('/alerts') ? alerts : sensors),
    })),
  );
}

const row = (code: string) => screen.getByRole('button', { name: new RegExp(code) });
const searchbox = () => screen.getByRole('searchbox', { name: 'Search sensors' });

describe('SensorFleet', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    usePreferencesStore.setState(DEFAULT_PREFERENCES);
    useAppStore.setState({
      selectedSensorId: null,
      hoveredSensorId: null,
      sensorFocusRequest: null,
    });
  });

  it('renders loading state initially', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => new Promise(() => {})),
    );

    renderWithClient(<SensorFleet />);

    expect(screen.getByText(/fetching telemetry nodes/i)).toBeInTheDocument();
  });

  it('reports a failed fleet load', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({}) }),
    );

    renderWithClient(<SensorFleet />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to load sensor fleet');
  });

  it('explains an empty fleet', async () => {
    stubApi([]);

    renderWithClient(<SensorFleet />);

    expect(await screen.findByText(/no sensors found in database/i)).toBeInTheDocument();
  });

  it('lists sensors with their state, alerts and coordinates', async () => {
    stubApi(fleet, [
      alert(ids[2], { severity: 'critical' }),
      alert(ids[2], { type: 'humidity_drop', severity: 'info' }),
    ]);

    renderWithClient(<SensorFleet />);

    expect(await screen.findByText('2/3 active')).toBeInTheDocument();
    expect(within(row('SN-TEST-02')).getByText('INACTIVE')).toBeInTheDocument();
    await waitFor(() =>
      expect(within(row('SN-TEST-03')).getByText(/CRIT/)).toHaveTextContent('CRIT ×2'),
    );
    expect(within(row('SN-TEST-01')).getByText('[-74.500, 46.200]')).toBeInTheDocument();
  });

  it('searches by code and filters by state, remembering the filter', async () => {
    const user = userEvent.setup();
    stubApi(fleet, [alert(ids[2])]);

    renderWithClient(<SensorFleet />);
    await screen.findByText('SN-TEST-01');

    await user.type(searchbox(), '03');
    expect(screen.queryByText('SN-TEST-01')).not.toBeInTheDocument();
    expect(screen.getByText('SN-TEST-03')).toBeInTheDocument();

    await user.clear(searchbox());
    await user.click(screen.getByRole('button', { name: 'Inactive' }));
    expect(screen.getByText('SN-TEST-02')).toBeInTheDocument();
    expect(screen.queryByText('SN-TEST-01')).not.toBeInTheDocument();
    expect(usePreferencesStore.getState().sensorFilter).toBe('inactive');

    await user.click(screen.getByRole('button', { name: 'Alerting' }));
    await waitFor(() => expect(screen.getByText('SN-TEST-03')).toBeInTheDocument());
    expect(screen.queryByText('SN-TEST-02')).not.toBeInTheDocument();

    await user.type(searchbox(), 'nope');
    expect(screen.getByText('No sensors match this search or filter.')).toBeInTheDocument();
  });

  it('selects nothing on its own, then lets the operator pick or deselect', async () => {
    const user = userEvent.setup();
    stubApi(fleet);

    renderWithClient(<SensorFleet />);

    await screen.findByText('SN-TEST-01');
    expect(useAppStore.getState().selectedSensorId).toBeNull();
    expect(row('SN-TEST-01')).not.toHaveAttribute('aria-current');

    await user.click(row('SN-TEST-03'));
    expect(useAppStore.getState().selectedSensorId).toBe(ids[2]);
    expect(row('SN-TEST-03')).toHaveAttribute('aria-current', 'true');
    // Selecting never moves the map; only "Locate on map" does.
    expect(useAppStore.getState().sensorFocusRequest).toBeNull();

    // Clicking the selected row deselects it.
    await user.click(row('SN-TEST-03'));
    expect(useAppStore.getState().selectedSensorId).toBeNull();
  });

  it('keeps an existing selection', async () => {
    useAppStore.setState({ selectedSensorId: ids[2] });
    stubApi(fleet);

    renderWithClient(<SensorFleet />);

    await screen.findByText('SN-TEST-01');
    expect(useAppStore.getState().selectedSensorId).toBe(ids[2]);
  });

  it('highlights the hovered sensor for the map', async () => {
    const user = userEvent.setup();
    stubApi(fleet);

    renderWithClient(<SensorFleet />);

    await user.hover(await screen.findByRole('button', { name: /SN-TEST-02/ }));
    expect(useAppStore.getState().hoveredSensorId).toBe(ids[1]);

    await user.unhover(row('SN-TEST-02'));
    expect(useAppStore.getState().hoveredSensorId).toBeNull();
  });

  it('orders sensors by code, naturally', async () => {
    stubApi([
      sensor(0, { code: 'SN-10' }),
      sensor(1, { code: 'SN-2' }),
      sensor(2, { code: 'SN-1' }),
    ]);

    renderWithClient(<SensorFleet />);

    await screen.findByText('SN-1');
    const rows = within(screen.getByRole('region', { name: 'Sensors' })).getAllByRole('button', {
      name: /^SN-/,
    });
    expect(rows.map((row) => row.textContent?.split('[')[0])).toEqual(['SN-1', 'SN-2', 'SN-10']);
  });
});
