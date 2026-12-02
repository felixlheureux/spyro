import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import type { TelemetryHistoryResponse } from '@spyro/contracts';
import { SensorHistory } from '../SensorHistory';
import { renderWithClient } from '../../../test/test-utils';
import { DEFAULT_PREFERENCES, usePreferencesStore } from '../../../store/preferences-store';

const sensorId = '550e8400-e29b-41d4-a716-446655440000';
const sensorCode = 'SN-TREMBLANT-024';
const historyUrl = `/api/sensors/${sensorId}/telemetry/history`;

const mockHistory: TelemetryHistoryResponse = {
  from: '2026-10-28T12:00:00.000Z',
  to: '2026-10-28T13:00:00.000Z',
  items: [
    {
      sensorId,
      observedAt: '2026-10-28T12:30:00.000Z',
      temperature: 23.5,
      humidity: 48.2,
      windSpeed: 17.8,
      windDirection: 277,
      smoke: 0.028,
      battery: 97,
    },
  ],
  totalReadings: 1,
  downsampled: false,
};

const server = setupServer(http.get(historyUrl, () => HttpResponse.json(mockHistory)));

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
});

afterEach(() => {
  server.resetHandlers();
  usePreferencesStore.setState(DEFAULT_PREFERENCES);
});

afterAll(() => {
  server.close();
});

describe('SensorHistory Component', () => {
  it('shows the history right away and displays available measurements', async () => {
    renderWithClient(<SensorHistory sensorId={sensorId} sensorCode={sensorCode} />);

    expect(
      screen.getByRole('region', { name: `Telemetry History — ${sensorCode}` }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'History' })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await screen.findByRole('figure', { name: 'Temperature (°C)' });

    expect(
      screen.queryByText('1 measurements available over the last hour.'),
    ).not.toBeInTheDocument();

    expect(screen.getByRole('tab', { name: 'Temperature' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('tab', { name: 'Humidity' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Wind Speed' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Battery' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Smoke (PM2.5)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Wind Direction' })).toBeInTheDocument();

    expect(screen.getAllByRole('figure')).toHaveLength(1);
    expect(screen.getByRole('figure', { name: 'Temperature (°C)' })).toBeInTheDocument();
  });

  it('displays humidity when its tab is clicked', async () => {
    const user = userEvent.setup();

    renderWithClient(<SensorHistory sensorId={sensorId} sensorCode={sensorCode} />);

    expect(await screen.findByRole('figure', { name: 'Temperature (°C)' })).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Humidity' }));

    expect(screen.getByRole('tab', { name: 'Humidity' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Temperature' })).toHaveAttribute(
      'aria-selected',
      'false',
    );

    expect(screen.getByRole('figure', { name: 'Humidity (%)' })).toBeInTheDocument();
    expect(screen.queryByRole('figure', { name: 'Temperature (°C)' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('figure')).toHaveLength(1);
  });

  it('displays Smoke (PM2.5) when its tab is clicked', async () => {
    const user = userEvent.setup();

    renderWithClient(<SensorHistory sensorId={sensorId} sensorCode={sensorCode} />);

    await screen.findByRole('figure', { name: 'Temperature (°C)' });

    await user.click(screen.getByRole('tab', { name: 'Smoke (PM2.5)' }));

    expect(screen.getByRole('figure', { name: 'Smoke (PM2.5) (µg/m³)' })).toBeInTheDocument();

    expect(screen.queryByRole('figure', { name: 'Temperature (°C)' })).not.toBeInTheDocument();

    expect(screen.getAllByRole('figure')).toHaveLength(1);
  });

  it('displays wind direction when its tab is clicked', async () => {
    const user = userEvent.setup();

    renderWithClient(<SensorHistory sensorId={sensorId} sensorCode={sensorCode} />);

    await screen.findByRole('figure', { name: 'Temperature (°C)' });

    const windDirectionTab = screen.getByRole('tab', { name: 'Wind Direction' });

    await user.click(windDirectionTab);

    expect(windDirectionTab).toHaveAttribute('aria-selected', 'true');

    expect(screen.getByRole('figure', { name: 'Wind Direction' })).toBeInTheDocument();

    expect(screen.queryByRole('figure', { name: 'Temperature (°C)' })).not.toBeInTheDocument();

    expect(screen.getAllByRole('figure')).toHaveLength(1);
  });

  it('displays observation counts and percentages in the wind direction tooltip', async () => {
    server.use(
      http.get(historyUrl, () =>
        HttpResponse.json({
          ...mockHistory,
          items: [
            {
              ...mockHistory.items[0],
              windDirection: 0,
            },
            {
              ...mockHistory.items[0],
              observedAt: '2026-10-28T12:31:00.000Z',
              windDirection: 5,
            },
            {
              ...mockHistory.items[0],
              observedAt: '2026-10-28T12:32:00.000Z',
              windDirection: 90,
            },
          ],
          totalReadings: 3,
        }),
      ),
    );

    const user = userEvent.setup();

    renderWithClient(<SensorHistory sensorId={sensorId} sensorCode={sensorCode} />);

    await user.click(await screen.findByRole('tab', { name: 'Wind Direction' }));

    const rose = screen.getByRole('figure', { name: 'Wind Direction' });
    const sectors = rose.querySelectorAll('.recharts-pie-sector');

    expect(sectors).toHaveLength(8);

    // The first sector represents north.
    await user.hover(sectors[0]);

    expect(await screen.findByText('From N')).toBeVisible();
    expect(screen.getByText('2 observations (66.7%)')).toBeVisible();
  });

  it('renders a message when all wind observations are calm', async () => {
    server.use(
      http.get(historyUrl, () =>
        HttpResponse.json({
          ...mockHistory,
          items: [
            {
              ...mockHistory.items[0],
              windDirection: 0,
              windSpeed: 0,
            },
            {
              ...mockHistory.items[0],
              observedAt: '2026-10-28T12:31:00.000Z',
              windDirection: 180,
              windSpeed: 0,
            },
          ],
          totalReadings: 2,
        }),
      ),
    );

    const user = userEvent.setup();

    renderWithClient(<SensorHistory sensorId={sensorId} sensorCode={sensorCode} />);

    await user.click(await screen.findByRole('tab', { name: 'Wind Direction' }));

    expect(
      screen.getByText('No directional wind observations are available for this period.'),
    ).toBeVisible();

    expect(
      screen.getByText('2 calm wind observations excluded from direction frequencies.'),
    ).toBeVisible();

    expect(screen.queryByText('Observation frequency')).not.toBeInTheDocument();
  });

  it('loads six hours of history when its period button is clicked', async () => {
    const requests: URL[] = [];

    server.use(
      http.get(historyUrl, ({ request }) => {
        const url = new URL(request.url);
        requests.push(url);

        if (url.searchParams.get('hours') === '6') {
          return HttpResponse.json({
            ...mockHistory,
            from: '2026-10-28T07:00:00.000Z',
            items: [
              {
                ...mockHistory.items[0],
                observedAt: '2026-10-28T08:00:00.000Z',
              },
              mockHistory.items[0],
            ],
            totalReadings: 2,
            downsampled: false,
          });
        }

        return HttpResponse.json(mockHistory);
      }),
    );

    const user = userEvent.setup();

    renderWithClient(<SensorHistory sensorId={sensorId} sensorCode={sensorCode} />);

    await screen.findByRole('figure', { name: 'Temperature (°C)' });

    expect(screen.getByRole('button', { name: '1 h' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '12 h' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '24 h' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '6 h' }));
    await user.click(await screen.findByRole('button', { name: /History information/ }));

    expect(
      await screen.findByText('2 measurements available over the last 6 hours.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Requested period: last 6 hours.')).toBeInTheDocument();

    expect(screen.getByRole('button', { name: '6 h' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '1 h' })).toHaveAttribute('aria-pressed', 'false');

    // History refreshes every second: only check which periods were requested.
    const periods = requests.map((url) => url.searchParams.get('hours'));
    expect(new Set(periods)).toEqual(new Set(['1', '6']));
    expect(periods.at(-1)).toBe('6');
    expect(requests.every((url) => url.searchParams.get('maxPoints') === '1000')).toBe(true);
  });

  it('keeps the previous chart and selected measurement while a new period loads', async () => {
    const requestedHours: string[] = [];
    let releaseHistory: (() => void) | undefined;

    const pendingResponse = new Promise<void>((resolve) => {
      releaseHistory = resolve;
    });

    server.use(
      http.get(historyUrl, async ({ request }) => {
        const hours = new URL(request.url).searchParams.get('hours') ?? '';
        requestedHours.push(hours);

        if (hours === '24') {
          await pendingResponse;

          return HttpResponse.json({
            ...mockHistory,
            from: '2026-10-27T13:00:00.000Z',
          });
        }

        return HttpResponse.json(mockHistory);
      }),
    );

    const user = userEvent.setup();

    renderWithClient(<SensorHistory sensorId={sensorId} sensorCode={sensorCode} />);

    await screen.findByRole('figure', { name: 'Temperature (°C)' });

    await user.click(screen.getByRole('tab', { name: 'Humidity' }));
    expect(screen.getByRole('figure', { name: 'Humidity (%)' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '24 h' }));

    try {
      // History refreshes every second, so the 1 h period may be requested more than once.
      await waitFor(() => expect(requestedHours.at(-1)).toBe('24'));
      expect(new Set(requestedHours)).toEqual(new Set(['1', '24']));

      expect(screen.queryByText('Loading measurement history...')).not.toBeInTheDocument();
      expect(screen.getByRole('figure', { name: 'Humidity (%)' })).toBeInTheDocument();
    } finally {
      releaseHistory?.();
    }

    expect(await screen.findByRole('figure', { name: 'Humidity (%)' })).toBeInTheDocument();

    expect(screen.getByRole('tab', { name: 'Humidity' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: '24 h' })).toHaveAttribute('aria-pressed', 'true');
    expect(new Set(requestedHours)).toEqual(new Set(['1', '24']));

    await user.click(screen.getByRole('button', { name: /History information/ }));

    expect(await screen.findByText('Requested period: last 24 hours.')).toBeInTheDocument();
  });

  it('renders an empty message when no measurements are available', async () => {
    server.use(
      http.get(historyUrl, () =>
        HttpResponse.json({
          ...mockHistory,
          items: [],
          totalReadings: 0,
          downsampled: false,
        }),
      ),
    );

    renderWithClient(<SensorHistory sensorId={sensorId} sensorCode={sensorCode} />);

    expect(
      await screen.findByText('No measurements available for this period.'),
    ).toBeInTheDocument();
  });

  it('reloads history after an error when retry is clicked', async () => {
    server.use(
      http.get(historyUrl, () =>
        HttpResponse.json(
          {
            error: {
              code: 'INTERNAL_ERROR',
              message: 'History unavailable',
              requestId: 'test-request',
            },
          },
          { status: 500 },
        ),
      ),
    );

    const user = userEvent.setup();

    renderWithClient(<SensorHistory sensorId={sensorId} sensorCode={sensorCode} />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Failed to load measurement history.',
    );

    server.use(http.get(historyUrl, () => HttpResponse.json(mockHistory)));

    await user.click(screen.getByRole('button', { name: 'Retry' }));

    await screen.findByRole('figure', { name: 'Temperature (°C)' });

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('renders a limitation when all measurements fall within a single chart point', async () => {
    server.use(
      http.get(historyUrl, () =>
        HttpResponse.json({
          ...mockHistory,
          totalReadings: 2,
          downsampled: true,
        }),
      ),
    );

    const user = userEvent.setup();

    renderWithClient(<SensorHistory sensorId={sensorId} sensorCode={sensorCode} />);

    const infoButton = await screen.findByRole('button', {
      name: /History information/,
    });

    expect(infoButton).toHaveAccessibleName('History information — limited data');

    await user.click(infoButton);

    expect(
      await screen.findByText(
        'All available measurements fall within a single chart point. More measurements are needed to observe a trend.',
      ),
    ).toBeInTheDocument();

    const availablePeriod = screen.getByText(/Available measurements:/);
    expect(availablePeriod.querySelectorAll('time')).toHaveLength(1);

    const graph = screen.getByRole('figure', { name: 'Temperature (°C)' });
    expect(graph.querySelectorAll('circle')).toHaveLength(1);
  });

  it('renders a message when only one measurement is available', async () => {
    const user = userEvent.setup();

    renderWithClient(<SensorHistory sensorId={sensorId} sensorCode={sensorCode} />);

    await user.click(await screen.findByRole('button', { name: /History information/ }));

    expect(
      await screen.findByText(
        'Only one measurement is available. More measurements are needed to observe a trend.',
      ),
    ).toBeInTheDocument();

    expect(screen.getByRole('figure', { name: 'Temperature (°C)' })).toBeInTheDocument();
    expect(screen.queryByText(/The chart averages/)).not.toBeInTheDocument();
  });

  it('renders a message when measurements are downsampled', async () => {
    server.use(
      http.get(historyUrl, () =>
        HttpResponse.json({
          ...mockHistory,
          items: [
            mockHistory.items[0],
            {
              ...mockHistory.items[0],
              observedAt: '2026-10-28T12:31:00.000Z',
            },
          ],
          totalReadings: 10,
          downsampled: true,
        }),
      ),
    );

    const user = userEvent.setup();

    renderWithClient(<SensorHistory sensorId={sensorId} sensorCode={sensorCode} />);

    await user.click(await screen.findByRole('button', { name: /History information/ }));

    expect(
      await screen.findByText(
        'The chart averages 10 measurements into 2 points. Brief variations may not appear.',
      ),
    ).toBeInTheDocument();

    expect(screen.getByRole('figure', { name: 'Temperature (°C)' })).toBeInTheDocument();
    expect(screen.queryByText(/Only one measurement is available/)).not.toBeInTheDocument();
  });

  it('displays the first and last available measurement dates', async () => {
    server.use(
      http.get(historyUrl, () =>
        HttpResponse.json({
          ...mockHistory,
          items: [
            {
              ...mockHistory.items[0],
              observedAt: '2026-10-28T12:15:00.000Z',
            },
            {
              ...mockHistory.items[0],
              observedAt: '2026-10-28T12:45:00.000Z',
            },
          ],
          totalReadings: 2,
          downsampled: false,
        }),
      ),
    );

    const user = userEvent.setup();

    renderWithClient(<SensorHistory sensorId={sensorId} sensorCode={sensorCode} />);

    await user.click(await screen.findByRole('button', { name: /History information/ }));

    const availablePeriod = await screen.findByText(/Available measurements:/);
    const dates = availablePeriod.querySelectorAll('time');

    expect(screen.getByText('Requested period: last hour.')).toBeInTheDocument();

    expect(dates).toHaveLength(2);
    expect(dates[0]).toHaveAttribute('datetime', '2026-10-28T12:15:00.000Z');
    expect(dates[1]).toHaveAttribute('datetime', '2026-10-28T12:45:00.000Z');
  });

  it('displays only one date when a single measurement is available', async () => {
    const user = userEvent.setup();

    renderWithClient(<SensorHistory sensorId={sensorId} sensorCode={sensorCode} />);

    await user.click(await screen.findByRole('button', { name: /History information/ }));

    const availablePeriod = await screen.findByText(/Available measurements:/);
    const dates = availablePeriod.querySelectorAll('time');

    expect(dates).toHaveLength(1);
    expect(dates[0]).toHaveAttribute('datetime', '2026-10-28T12:30:00.000Z');
  });

  it('renders an empty message when the selected measurement is unavailable', async () => {
    server.use(
      http.get(historyUrl, () =>
        HttpResponse.json({
          ...mockHistory,
          items: [{ ...mockHistory.items[0], temperature: null }],
        }),
      ),
    );

    renderWithClient(<SensorHistory sensorId={sensorId} sensorCode={sensorCode} />);

    expect(await screen.findByText('No values available for this period.')).toBeVisible();

    expect(screen.getByRole('figure', { name: 'Temperature (°C)' })).toBeInTheDocument();
  });

  it('displays zero humidity when temperature is unavailable', async () => {
    server.use(
      http.get(historyUrl, () =>
        HttpResponse.json({
          ...mockHistory,
          items: [
            {
              ...mockHistory.items[0],
              temperature: null,
              humidity: 0,
            },
          ],
        }),
      ),
    );

    const user = userEvent.setup();

    renderWithClient(<SensorHistory sensorId={sensorId} sensorCode={sensorCode} />);

    await user.click(await screen.findByRole('tab', { name: 'Humidity' }));

    const graph = screen.getByRole('figure', { name: 'Humidity (%)' });

    expect(screen.queryByText('No values available for this period.')).not.toBeInTheDocument();

    expect(graph.querySelectorAll('circle')).toHaveLength(1);
    expect(screen.getAllByRole('figure')).toHaveLength(1);
  });

  it('refreshes history automatically without resetting the selected measurement', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });

    let requestCount = 0;

    server.use(
      http.get(historyUrl, () => {
        requestCount += 1;

        if (requestCount === 1) {
          return HttpResponse.json(mockHistory);
        }

        return HttpResponse.json({
          ...mockHistory,
          items: [
            mockHistory.items[0],
            {
              ...mockHistory.items[0],
              observedAt: '2026-10-28T12:30:01.000Z',
              temperature: 24.5,
              humidity: 50,
            },
          ],
          totalReadings: 2,
        });
      }),
    );

    const user = userEvent.setup();
    const { unmount } = renderWithClient(
      <SensorHistory sensorId={sensorId} sensorCode={sensorCode} />,
    );

    try {
      await user.click(await screen.findByRole('tab', { name: 'Humidity' }));
      await user.click(screen.getByRole('button', { name: /History information/ }));

      expect(await screen.findByText('1 measurements available over the last hour.')).toBeVisible();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });

      expect(await screen.findByText('2 measurements available over the last hour.')).toBeVisible();

      expect(requestCount).toBe(2);
      expect(screen.getByRole('tab', { name: 'Humidity' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      expect(screen.getByRole('figure', { name: 'Humidity (%)' })).toBeInTheDocument();
    } finally {
      unmount();
      vi.useRealTimers();
    }
  });

  it('stops refreshing history when it is no longer shown', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });

    let requestCount = 0;

    server.use(
      http.get(historyUrl, () => {
        requestCount += 1;
        return HttpResponse.json(mockHistory);
      }),
    );

    const { unmount } = renderWithClient(
      <SensorHistory sensorId={sensorId} sensorCode={sensorCode} />,
    );

    try {
      await screen.findByRole('figure', { name: 'Temperature (°C)' });
      expect(requestCount).toBe(1);

      unmount();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });

      expect(requestCount).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('remembers the selected period', async () => {
    const user = userEvent.setup();
    renderWithClient(<SensorHistory sensorId={sensorId} sensorCode={sensorCode} />);

    await user.click(screen.getByRole('button', { name: '12 h' }));

    expect(usePreferencesStore.getState().historyHours).toBe(12);
  });

  it('opens the chart large in a dialog, on the same measurement', async () => {
    const user = userEvent.setup();
    renderWithClient(<SensorHistory sensorId={sensorId} sensorCode={sensorCode} />);

    await screen.findByRole('figure', { name: 'Temperature (°C)' });
    await user.click(screen.getByRole('tab', { name: 'Humidity' }));
    await user.click(screen.getByRole('button', { name: 'Expand chart' }));

    const dialog = await screen.findByRole('dialog', { name: `History — ${sensorCode}` });
    expect(within(dialog).getByText('Last hour')).toBeInTheDocument();
    expect(within(dialog).getByRole('tab', { name: 'Humidity' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(within(dialog).getByRole('figure', { name: 'Humidity (%)' })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
