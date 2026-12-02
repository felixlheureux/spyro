import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CurrentRegionalWeather } from '@spyro/contracts';
import { WeatherChip } from '../WeatherChip';
import { renderWithClient } from '../../../test/test-utils';

const currentWeather: CurrentRegionalWeather = {
  observedAt: '2026-10-28T18:30:00.000Z',
  temperature: 23.85,
  humidity: 43.5,
  windSpeed: 6,
  windDirection: 120,
};

function weatherResponse(weather: CurrentRegionalWeather) {
  return { ok: true, status: 200, json: async () => weather };
}

const failedResponse = {
  ok: false,
  status: 500,
  json: async () => ({
    error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
  }),
};

const trigger = () => screen.getByRole('button', { name: 'Current regional weather' });

async function openDetails() {
  await userEvent.setup().click(trigger());
}

describe('WeatherChip', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows a loading state while the current weather is being fetched', async () => {
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise(() => {})));

    renderWithClient(<WeatherChip />);
    await openDetails();

    expect(screen.getByText('Loading current weather...')).toBeInTheDocument();
  });

  it('summarizes the current weather in the bar', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(weatherResponse(currentWeather)));

    renderWithClient(<WeatherChip />);

    await waitFor(() => expect(trigger()).toHaveTextContent('23.9°C'));
    expect(trigger()).toHaveTextContent('RH44%');
    expect(trigger()).toHaveTextContent('6km/h');
  });

  it('renders every current weather measurement in the details', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(weatherResponse(currentWeather)));

    renderWithClient(<WeatherChip />);
    await waitFor(() => expect(trigger()).toHaveTextContent('23.9°C'));
    await openDetails();

    expect(screen.getByText('43.5%')).toBeInTheDocument();
    expect(screen.getByText('6.0 km/h')).toBeInTheDocument();
    expect(screen.getByText('From 120°')).toBeInTheDocument();
    expect(screen.getByText(/Replayed from historical observations/)).toBeInTheDocument();
  });

  it('identifies unavailable measurements while keeping the available ones', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          weatherResponse({ ...currentWeather, humidity: null, windDirection: null }),
        ),
    );

    renderWithClient(<WeatherChip />);
    await waitFor(() => expect(trigger()).toHaveTextContent('23.9°C'));
    await openDetails();

    expect(screen.getByText('6.0 km/h')).toBeInTheDocument();
    expect(screen.getAllByText('Unavailable')).toHaveLength(2);
  });

  it('shows a calm wind instead of a direction when the wind speed is zero', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(weatherResponse({ ...currentWeather, windSpeed: 0 })),
    );

    renderWithClient(<WeatherChip />);
    await waitFor(() => expect(trigger()).toHaveTextContent('CALM'));
    await openDetails();

    expect(screen.getByText('Calm')).toBeInTheDocument();
    expect(screen.getByText('0.0 km/h')).toBeInTheDocument();
    expect(screen.queryByText('From 120°')).not.toBeInTheDocument();
  });

  it('informs the operator when the current weather cannot be fetched and retries on demand', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(failedResponse)
      .mockResolvedValueOnce(weatherResponse(currentWeather));
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    renderWithClient(<WeatherChip />);
    await user.click(trigger());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Failed to load current weather.');

    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('From 120°')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
