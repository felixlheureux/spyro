import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import type { Alert } from '@spyro/contracts';
import { Toaster } from '@/components/ui/sonner';
import { useAppStore } from '@/store/app-store';
import { usePreferencesStore } from '@/store/preferences-store';
import { AlertNotifier } from '../AlertNotifier';
import { renderWithClient } from '../../../test/test-utils';

const activeAlert: Alert = {
  id: '11111111-1111-4111-8111-111111111111',
  sensorId: '22222222-2222-4222-8222-222222222222',
  type: 'temperature_rise',
  severity: 'warning',
  status: 'active',
  measuredValue: 24,
  referenceValue: 18,
  firstDetectedAt: '2026-11-14T15:00:00.000Z',
  lastDetectedAt: '2026-11-14T15:00:05.000Z',
  acknowledgedAt: null,
  resolvedAt: null,
};

function mockApi(alerts: Alert[], sensors: { id: string; code: string }[] = []) {
  const fetchMock = vi.fn((url: string, _init?: RequestInit) =>
    Promise.resolve({
      ok: true,
      status: 200,
      json: async () =>
        url === '/api/alerts' ? alerts : url === '/api/sensors' ? sensors : alerts[0],
    }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderNotifier() {
  return renderWithClient(
    <>
      <AlertNotifier />
      <Toaster closeButton />
    </>,
  );
}

const acknowledgeCalls = (fetchMock: ReturnType<typeof mockApi>) =>
  fetchMock.mock.calls.filter(([url]) => url === `/api/alerts/${activeAlert.id}/acknowledge`);

describe('AlertNotifier', () => {
  beforeEach(() => {
    useAppStore.setState({ selectedAlertId: null });
  });

  afterEach(() => {
    act(() => toast.dismiss());
    vi.unstubAllGlobals();
  });

  it('shows a notification with the type, severity and values of an active alert', async () => {
    mockApi([activeAlert]);

    renderNotifier();

    expect(await screen.findByText('Temperature rise · Warning')).toBeInTheDocument();
    expect(screen.getByText('24.0°C, 5-min average 18.0°C (+6.0°C)')).toBeInTheDocument();
  });

  it('names the sensor in the notification when the fleet is known', async () => {
    mockApi([activeAlert], [{ id: activeAlert.sensorId, code: 'SN-TREMBLANT-007' }]);

    renderNotifier();

    expect(
      await screen.findByText('SN-TREMBLANT-007 · 24.0°C, 5-min average 18.0°C (+6.0°C)'),
    ).toBeInTheDocument();
  });

  it('shows a humidity gap in points, not as a percentage change', async () => {
    mockApi([{ ...activeAlert, type: 'humidity_drop', measuredValue: 5, referenceValue: 49.1 }]);

    renderNotifier();

    expect(await screen.findByText('5.0%, 5-min average 49.1% (-44.1 pts)')).toBeInTheDocument();
  });

  it('does not notify an alert already seen by the operator', async () => {
    const fetchMock = mockApi([{ ...activeAlert, status: 'acknowledged' }]);

    renderNotifier();

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/alerts', expect.anything()));
    expect(screen.queryByText('Temperature rise · Warning')).not.toBeInTheDocument();
  });

  it('acknowledges the alert when the notification is closed', async () => {
    const fetchMock = mockApi([activeAlert]);
    renderNotifier();
    await screen.findByText('Temperature rise · Warning');

    fireEvent.click(screen.getByRole('button', { name: /close/i }));

    await waitFor(() => expect(acknowledgeCalls(fetchMock)).toHaveLength(1));
  });

  it('clears every notification at once and acknowledges their alerts', async () => {
    const otherAlert = { ...activeAlert, id: '33333333-3333-4333-8333-333333333333' };
    const fetchMock = mockApi([activeAlert, otherAlert]);
    renderNotifier();
    await screen.findAllByText('Temperature rise · Warning');
    // Only shown once the stack opens on hover.
    expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull();
    fireEvent.mouseMove(document.querySelector('[data-sonner-toaster]')!);

    fireEvent.click(await screen.findByRole('button', { name: 'Clear all' }));

    await waitFor(() =>
      expect(
        fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/acknowledge')),
      ).toHaveLength(2),
    );
    await waitFor(() => expect(screen.queryByRole('button', { name: /Clear all/ })).toBeNull());
  });

  it('notifies the most severe alerts first and counts the others in one summary', async () => {
    const alerts = Array.from({ length: 5 }, (_, index) => ({
      ...activeAlert,
      id: `33333333-3333-4333-8333-33333333333${index}`,
      severity: (index === 4 ? 'critical' : 'info') as Alert['severity'],
      lastDetectedAt: `2026-11-14T15:00:0${index}.000Z`,
    }));
    const fetchMock = mockApi(alerts);
    renderNotifier();

    expect(await screen.findByText('Temperature rise · Critical')).toBeInTheDocument();
    expect(screen.getAllByText('Temperature rise · Info')).toHaveLength(2);
    expect(screen.getByText('2 more new alerts')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'View alerts' }));
    expect(usePreferencesStore.getState().panelTab).toBe('alerts');
    expect(screen.getByText('2 more new alerts')).toBeInTheDocument();

    // Closing the summary marks the two oldest info alerts as seen, in one request.
    const summary = screen.getByText('2 more new alerts').closest('[data-sonner-toast]')!;
    fireEvent.click(within(summary as HTMLElement).getByRole('button', { name: /close/i }));
    await waitFor(() => {
      const bulk = fetchMock.mock.calls.find(([url]) => url === '/api/alerts/acknowledge');
      expect(JSON.parse(String(bulk?.[1]?.body)).alertIds.sort()).toEqual(
        [alerts[0].id, alerts[1].id].sort(),
      );
    });
  });

  it('gives a place to a new more severe alert and keeps cards stable at equal severity', async () => {
    const alert = (index: number, severity: Alert['severity']) => ({
      ...activeAlert,
      id: `44444444-4444-4444-8444-44444444444${index}`,
      severity,
      lastDetectedAt: `2026-11-14T15:00:0${index}.000Z`,
    });
    const infos = [alert(0, 'info'), alert(1, 'info'), alert(2, 'info')];
    const fetchMock = mockApi(infos);
    const { queryClient } = renderNotifier();
    await waitFor(() => expect(screen.getAllByText('Temperature rise · Info')).toHaveLength(3));

    // A newer info alert waits in the summary instead of rotating the cards.
    act(() => {
      queryClient.setQueryData(['alerts', 'list'], [...infos, alert(3, 'info')]);
    });
    expect(await screen.findByText('1 more new alert')).toBeInTheDocument();
    expect(screen.getAllByText('Temperature rise · Info')).toHaveLength(3);

    // A critical alert takes the place of the oldest info one, without acknowledging it.
    act(() => {
      queryClient.setQueryData(
        ['alerts', 'list'],
        [...infos, alert(3, 'info'), alert(4, 'critical')],
      );
    });
    expect(await screen.findByText('Temperature rise · Critical')).toBeInTheDocument();
    expect(await screen.findByText('2 more new alerts')).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText('Temperature rise · Info')).toHaveLength(2));
    expect(acknowledgeCalls(fetchMock)).toHaveLength(0);
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/acknowledge')),
    ).toHaveLength(0);
  });

  it('offers Clear all only for several notifications', async () => {
    mockApi([activeAlert]);
    renderNotifier();
    await screen.findByText('Temperature rise · Warning');
    fireEvent.mouseMove(document.querySelector('[data-sonner-toaster]')!);

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('button', { name: /Clear all/ })).toBeNull();
  });

  it('selects the alert when its details are opened, leaving the acknowledgement to the details', async () => {
    const fetchMock = mockApi([activeAlert]);
    renderNotifier();
    await screen.findByText('Temperature rise · Warning');

    fireEvent.click(screen.getByRole('button', { name: 'View details' }));

    expect(useAppStore.getState().selectedAlertId).toBe(activeAlert.id);
    expect(acknowledgeCalls(fetchMock)).toHaveLength(0);
  });

  it('notifies again when the severity of an alert rises', async () => {
    mockApi([activeAlert]);
    const { queryClient } = renderNotifier();
    await screen.findByText('Temperature rise · Warning');

    act(() => {
      queryClient.setQueryData(['alerts', 'list'], [{ ...activeAlert, severity: 'critical' }]);
    });

    expect(await screen.findByText('Temperature rise · Critical')).toBeInTheDocument();
  });

  it('removes the notification of an alert resolved from the list, without acknowledging it', async () => {
    const fetchMock = mockApi([activeAlert]);
    const { queryClient } = renderNotifier();
    await screen.findByText('Temperature rise · Warning');

    act(() => {
      queryClient.setQueryData(['alerts', 'list'], []);
    });

    await waitFor(() =>
      expect(screen.queryByText('Temperature rise · Warning')).not.toBeInTheDocument(),
    );
    expect(acknowledgeCalls(fetchMock)).toHaveLength(0);
  });

  it('keeps notifications displayed when a refresh fails', async () => {
    mockApi([activeAlert]);
    const { queryClient } = renderNotifier();
    await screen.findByText('Temperature rise · Warning');

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
    await act(() => queryClient.refetchQueries({ queryKey: ['alerts', 'list'] }));

    expect(screen.getByText('Temperature rise · Warning')).toBeInTheDocument();
  });
});
