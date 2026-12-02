import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import type { Map } from 'maplibre-gl';
import type {
  FireCell,
  FireGridResponse,
  FireStartResponse,
  FireWeatherSelection,
  GeoPoint,
} from '@spyro/contracts';
import { FireSimulationControls } from '../FireSimulationControls';
import type { FireIgnitionSelection } from '../FireIgnitionLayer';
import { renderWithClient } from '../../../test/test-utils';
import { api } from '@/api';
import { useAppStore } from '@/store/app-store';

const landCell: FireCell = {
  cellId: 'example-grid-v1:0:0',
  column: 0,
  row: 0,
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [-74.5, 46.2],
        [-74.4995, 46.2],
        [-74.4995, 46.2005],
        [-74.5, 46.2005],
        [-74.5, 46.2],
      ],
    ],
  },
  isWater: false,
};

const grid: FireGridResponse = { cells: [landCell] };
const ignitionPoint: GeoPoint = { type: 'Point', coordinates: [-74.49975, 46.20025] };
const selection: FireIgnitionSelection = { point: ignitionPoint, cell: landCell };
const secondSelection: FireIgnitionSelection = {
  point: { type: 'Point', coordinates: [-74.49925, 46.20025] },
  cell: { ...landCell, cellId: 'example-grid-v1:1:0', column: 1 },
};
const confirmedFire: FireStartResponse = {
  simulationId: '550e8400-e29b-41d4-a716-446655440000',
  ignitionCellId: landCell.cellId,
  ignitedAt: '2026-11-14T12:00:00.000Z',
  weather: {
    observedAt: '2026-11-14T12:00:00.000Z',
    temperature: 18.5,
    humidity: 45,
    windSpeed: 12,
    windDirection: 270,
    sources: {
      temperature: 'historical',
      humidity: 'historical',
      wind: 'historical',
    },
  },
};
const weatherSnapshot = confirmedFire.weather;
const regionalWeather = {
  observedAt: '2026-11-14T12:00:00.000Z',
  temperature: 18.5,
  humidity: 45,
  windSpeed: 12,
  windDirection: 270,
};

type MockLayerProps = {
  isSelecting: boolean;
  onSelect: (selection: FireIgnitionSelection) => void;
  onLocationError?: (message: string) => void;
  onLayerError?: (message: string | null) => void;
};

vi.mock('@/features/fires/FireIgnitionLayer', () => ({
  cellCenter: (cell: { column: number }) =>
    cell.column === 1 ? [-74.49925, 46.20025] : [-74.49975, 46.20025],
  FireIgnitionLayer: ({ isSelecting, onSelect, onLocationError, onLayerError }: MockLayerProps) => (
    <div>
      <button
        type="button"
        onClick={() => onLayerError?.('Simulation grid could not be displayed.')}
      >
        Fail test map display
      </button>
      {isSelecting && (
        <>
          <button type="button" onClick={() => onSelect(selection)}>
            Select test location
          </button>
          <button type="button" onClick={() => onSelect(secondSelection)}>
            Select second test location
          </button>
          <button
            type="button"
            onClick={() =>
              onLocationError?.('Choose a land cell. Ignition on water is not allowed.')
            }
          >
            Reject test location
          </button>
        </>
      )}
    </div>
  ),
}));

const fakeMap = {} as Map;

type HarnessProps = {
  map?: Map | null;
  onFireStarted?: (response: FireStartResponse) => void;
};

function ControlsHarness({ map: providedMap, onFireStarted }: HarnessProps) {
  const map = providedMap === undefined ? fakeMap : providedMap;
  const [isSelecting, setIsSelecting] = useState(false);
  const [endTargetId, setEndTargetId] = useState<string | null>(null);
  const queryClient = useQueryClient();

  return (
    <>
      <FireSimulationControls
        map={map}
        isSelecting={isSelecting}
        onSelectingChange={setIsSelecting}
        onFireStarted={onFireStarted}
        endTargetId={endTargetId}
        onEndTargetChange={setEndTargetId}
      />
      <button
        type="button"
        onClick={() => {
          const currentFire = queryClient.getQueryData(api.fires.current().queryKey);
          if (currentFire?.status === 'active') {
            setEndTargetId(currentFire.fire.simulationId);
          }
        }}
      >
        Open end confirmation
      </button>
    </>
  );
}

const renderedControls: ReturnType<typeof renderWithClient>[] = [];

function renderControls(props: HarnessProps = {}) {
  const result = renderWithClient(<ControlsHarness {...props} />);
  renderedControls.push(result);
  return result;
}

const launcher = () => screen.queryByRole('button', { name: 'Simulate fire' });
const confirmation = () => screen.findByRole('dialog', { name: 'Start simulated fire?' });

async function startPicking(user: ReturnType<typeof userEvent.setup>) {
  const button = await screen.findByRole('button', { name: 'Simulate fire' });
  await waitFor(() => expect(button).toBeEnabled());
  await user.click(button);
}

async function openAndSelectLocation(user: ReturnType<typeof userEvent.setup>) {
  await startPicking(user);
  await user.click(await screen.findByRole('button', { name: 'Select test location' }));
}

async function confirmIgnition(user: ReturnType<typeof userEvent.setup>) {
  const dialog = await confirmation();
  await waitFor(() =>
    expect(within(dialog).getByRole('button', { name: 'Confirm ignition' })).toBeEnabled(),
  );
  await user.click(within(dialog).getByRole('button', { name: 'Confirm ignition' }));
}

async function openEndConfirmation(user: ReturnType<typeof userEvent.setup>) {
  // The launcher is hidden while a fire runs: discovery has seen it.
  await waitFor(() => expect(launcher()).not.toBeInTheDocument());
  await user.click(screen.getByRole('button', { name: 'Open end confirmation' }));
  return screen.findByRole('alertdialog', { name: 'End simulation?' });
}

const server = setupServer(
  http.get('/api/fires/current', () => HttpResponse.json({ status: 'idle' })),
  http.get('/api/fires/grid', () => HttpResponse.json(grid)),
  http.get('/api/weather/current', () => HttpResponse.json(regionalWeather)),
  http.post('/api/fires', () => HttpResponse.json(confirmedFire, { status: 201 })),
);

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
});

afterEach(() => {
  renderedControls.forEach(({ unmount, queryClient }) => {
    unmount();
    queryClient.clear();
  });
  renderedControls.length = 0;
  server.resetHandlers();
  useAppStore.setState({
    selectedSensorId: null,
    selectedAlertId: null,
    isDetailsOpen: false,
    activeFireSimulationId: null,
    activeFireIgnitionCellId: null,
  });
});

afterAll(() => {
  server.close();
});

describe('FireSimulationControls Component', () => {
  it('does not end the simulation when its confirmation is cancelled', async () => {
    let commands = 0;
    server.use(
      http.get('/api/fires/current', () =>
        HttpResponse.json({ status: 'active', fire: confirmedFire }),
      ),
      http.post('/api/fires/:simulationId/stop', () => {
        commands += 1;
        return HttpResponse.json({ simulationId: confirmedFire.simulationId });
      }),
    );
    useAppStore.getState().showStartedFire(confirmedFire);
    const user = userEvent.setup();
    renderControls();

    const dialog = await openEndConfirmation(user);
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(commands).toBe(0);
    expect(useAppStore.getState().activeFireSimulationId).toBe(confirmedFire.simulationId);
    expect(launcher()).not.toBeInTheDocument();
  });

  it('clears an old stop error when its confirmation is cancelled and reopened', async () => {
    let commands = 0;
    server.use(
      http.get('/api/fires/current', () =>
        HttpResponse.json({ status: 'active', fire: confirmedFire }),
      ),
      http.post('/api/fires/:simulationId/stop', () => {
        commands += 1;
        return HttpResponse.json(
          { error: { code: 'INTERNAL_ERROR', message: 'Unavailable' } },
          { status: 503 },
        );
      }),
    );
    const user = userEvent.setup();
    renderControls();
    const firstDialog = await openEndConfirmation(user);
    await user.click(within(firstDialog).getByRole('button', { name: 'Confirm end' }));
    expect(await within(firstDialog).findByRole('alert')).toHaveTextContent(
      'The end could not be confirmed.',
    );
    await user.click(within(firstDialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    const nextDialog = await openEndConfirmation(user);
    expect(within(nextDialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(nextDialog).getByRole('button', { name: 'Confirm end' })).toBeEnabled();
    expect(commands).toBe(1);
  });

  it('waits for the end acknowledgement, then keeps the results and allows a new start', async () => {
    let active = false;
    let commands = 0;
    let finish!: () => void;
    const acknowledgement = new Promise<void>((resolve) => {
      finish = resolve;
    });
    server.use(
      http.get('/api/fires/current', () =>
        HttpResponse.json(active ? { status: 'active', fire: confirmedFire } : { status: 'idle' }),
      ),
      http.post('/api/fires/:simulationId/stop', async ({ params }) => {
        commands += 1;
        await acknowledgement;
        active = false;
        return HttpResponse.json({ simulationId: params.simulationId });
      }),
    );
    useAppStore.getState().setSelectedSensorId('sensor-1');
    useAppStore.getState().setSelectedAlertId('alert-1');
    const onFireStarted = vi.fn();
    const user = userEvent.setup();
    const { queryClient } = renderControls({ onFireStarted });
    await openAndSelectLocation(user);
    expect(await confirmation()).toHaveTextContent(/Ignition at longitude/);
    active = true;
    act(() => useAppStore.getState().showStartedFire(confirmedFire));
    await act(() => queryClient.invalidateQueries({ queryKey: ['fires', 'current'] }));
    try {
      const dialog = await openEndConfirmation(user);
      // A fire discovered by another operator cancels the local draft.
      expect(
        screen.queryByRole('dialog', { name: 'Start simulated fire?' }),
      ).not.toBeInTheDocument();
      await user.click(within(dialog).getByRole('button', { name: 'Confirm end' }));
      await waitFor(() => expect(commands).toBe(1));

      expect(within(dialog).getByRole('button', { name: 'Ending simulation...' })).toBeDisabled();
      expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled();
      expect(launcher()).not.toBeInTheDocument();
      expect(useAppStore.getState().activeFireSimulationId).toBe(confirmedFire.simulationId);
    } finally {
      finish();
    }

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(launcher()).toBeEnabled();
    });
    expect(useAppStore.getState()).toMatchObject({
      activeFireSimulationId: confirmedFire.simulationId,
      activeFireIgnitionCellId: confirmedFire.ignitionCellId,
      selectedSensorId: 'sensor-1',
      selectedAlertId: 'alert-1',
      isDetailsOpen: true,
    });
    expect(onFireStarted).not.toHaveBeenCalled();
    expect(screen.queryByText(/Ignition at longitude/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'End simulation' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();
    expect(commands).toBe(1);
  });

  it('keeps an unconfirmed end visible and retries the same UUID after discovery becomes idle', async () => {
    let active = true;
    const commands: string[] = [];
    server.use(
      http.get('/api/fires/current', () =>
        HttpResponse.json(active ? { status: 'active', fire: confirmedFire } : { status: 'idle' }),
      ),
      http.post('/api/fires/:simulationId/stop', ({ params }) => {
        commands.push(String(params.simulationId));
        active = false;
        return commands.length === 1
          ? HttpResponse.json(
              { error: { code: 'INTERNAL_ERROR', message: 'ACK lost.' } },
              { status: 503 },
            )
          : HttpResponse.json({ simulationId: params.simulationId });
      }),
    );
    useAppStore.getState().showStartedFire(confirmedFire);
    const user = userEvent.setup();
    renderControls();
    const dialog = await openEndConfirmation(user);
    await user.click(within(dialog).getByRole('button', { name: 'Confirm end' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'The end could not be confirmed. Try again or refresh the current fire.',
    );
    expect(useAppStore.getState().activeFireSimulationId).toBe(confirmedFire.simulationId);
    expect(commands).toEqual([confirmedFire.simulationId]);
    const retry = within(dialog).getByRole('button', { name: 'Confirm end' });
    expect(retry).toBeEnabled();
    await user.click(retry);

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(commands).toEqual([confirmedFire.simulationId, confirmedFire.simulationId]);
    expect(useAppStore.getState()).toMatchObject({
      activeFireSimulationId: confirmedFire.simulationId,
      activeFireIgnitionCellId: confirmedFire.ignitionCellId,
    });
  });

  it('requires a new confirmation when the active simulation changes instead of ending the newer fire', async () => {
    const nextFire: FireStartResponse = {
      ...confirmedFire,
      simulationId: '550e8400-e29b-41d4-a716-446655440001',
    };
    let current: FireStartResponse | null = confirmedFire;
    const commands: string[] = [];
    server.use(
      http.get('/api/fires/current', () =>
        HttpResponse.json(current ? { status: 'active', fire: current } : { status: 'idle' }),
      ),
      http.post('/api/fires/:simulationId/stop', ({ params }) => {
        commands.push(String(params.simulationId));
        current = null;
        return HttpResponse.json({ simulationId: params.simulationId });
      }),
    );
    useAppStore.getState().showStartedFire(confirmedFire);
    const user = userEvent.setup();
    const { queryClient } = renderControls();
    const oldDialog = await openEndConfirmation(user);
    current = nextFire;
    await act(() => queryClient.invalidateQueries({ queryKey: ['fires', 'current'] }));
    act(() => useAppStore.getState().showStartedFire(nextFire));

    expect(within(oldDialog).getByRole('button', { name: 'Confirm end' })).toBeDisabled();
    expect(
      within(oldDialog).getByText(
        'The current simulation has changed. Close this dialog and try again.',
      ),
    ).toBeVisible();
    await user.click(within(oldDialog).getByRole('button', { name: 'Confirm end' }));
    expect(commands).toEqual([]);
    expect(useAppStore.getState().activeFireSimulationId).toBe(nextFire.simulationId);
    await user.click(within(oldDialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Open end confirmation' }));
    const newDialog = await screen.findByRole('alertdialog', { name: 'End simulation?' });
    await user.click(within(newDialog).getByRole('button', { name: 'Confirm end' }));

    await waitFor(() => expect(commands).toEqual([nextFire.simulationId]));
  });

  it('keeps a newer displayed fire when an older end acknowledgement arrives', async () => {
    const nextFire: FireStartResponse = {
      ...confirmedFire,
      simulationId: '550e8400-e29b-41d4-a716-446655440001',
      ignitionCellId: 'example-grid-v1:1:0',
    };
    let current = confirmedFire;
    const commands: string[] = [];
    let finish!: () => void;
    const acknowledgement = new Promise<void>((resolve) => {
      finish = resolve;
    });
    server.use(
      http.get('/api/fires/current', () => HttpResponse.json({ status: 'active', fire: current })),
      http.post('/api/fires/:simulationId/stop', async ({ params }) => {
        commands.push(String(params.simulationId));
        await acknowledgement;
        return HttpResponse.json({ simulationId: params.simulationId });
      }),
    );
    useAppStore.getState().showStartedFire(confirmedFire);
    const user = userEvent.setup();
    const { queryClient } = renderControls();
    try {
      const dialog = await openEndConfirmation(user);
      await user.click(within(dialog).getByRole('button', { name: 'Confirm end' }));
      await waitFor(() => expect(commands).toEqual([confirmedFire.simulationId]));
      current = nextFire;
      act(() => useAppStore.getState().showStartedFire(nextFire));
      await act(() => queryClient.invalidateQueries({ queryKey: ['fires', 'current'] }));
    } finally {
      finish();
    }

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(useAppStore.getState()).toMatchObject({
      activeFireSimulationId: nextFire.simulationId,
      activeFireIgnitionCellId: nextFire.ignitionCellId,
    });
    expect(launcher()).not.toBeInTheDocument();
    expect(commands).toEqual([confirmedFire.simulationId]);
  });

  it.each([
    { status: 403, message: 'You are not allowed to end this simulation.' },
    {
      status: 404,
      message: 'This simulation is no longer available. Check the current fire and try again.',
    },
    { status: 409, message: 'The simulation could not be ended in its current state.' },
  ])(
    'informs the operator of HTTP $status without hiding the fire',
    async ({ status, message }) => {
      let discoveries = 0;
      server.use(
        http.get('/api/fires/current', () => {
          discoveries += 1;
          return HttpResponse.json({ status: 'active', fire: confirmedFire });
        }),
        http.post('/api/fires/:simulationId/stop', () =>
          HttpResponse.json(
            {
              error: { code: 'INTERNAL_ERROR', message: 'End rejected.' },
            },
            { status },
          ),
        ),
      );
      useAppStore.getState().showStartedFire(confirmedFire);
      const user = userEvent.setup();
      renderControls();
      const dialog = await openEndConfirmation(user);
      const initialDiscoveries = discoveries;
      await user.click(within(dialog).getByRole('button', { name: 'Confirm end' }));

      expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
      expect(discoveries).toBeGreaterThan(initialDiscoveries);
      expect(useAppStore.getState().activeFireSimulationId).toBe(confirmedFire.simulationId);
      expect(within(dialog).getByRole('button', { name: 'Confirm end' })).toBeEnabled();
    },
  );

  it('offers to end the fire while a new start is unavailable', async () => {
    const onFireStarted = vi.fn();
    let commands = 0;
    server.use(
      http.get('/api/fires/current', () =>
        HttpResponse.json({ status: 'active', fire: confirmedFire }),
      ),
      http.post('/api/fires', () => {
        commands += 1;
        return HttpResponse.json(confirmedFire, { status: 201 });
      }),
    );
    renderControls({ onFireStarted });

    await waitFor(() => expect(launcher()).not.toBeInTheDocument());
    expect(screen.queryByRole('region', { name: 'Fire simulation' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'End simulation' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();
    expect(commands).toBe(0);
    expect(onFireStarted).not.toHaveBeenCalled();
  });

  it('waits for initial persistence and allows a new start after the fire finishes', async () => {
    let status: 'starting' | 'active' | 'idle' = 'idle';
    const onFireStarted = vi.fn();
    server.use(
      http.get('/api/fires/current', () =>
        HttpResponse.json(status === 'active' ? { status, fire: confirmedFire } : { status }),
      ),
    );
    const user = userEvent.setup();
    const { queryClient } = renderControls({ onFireStarted });
    await openAndSelectLocation(user);
    expect(await confirmation()).toBeVisible();

    status = 'starting';
    await act(() => queryClient.invalidateQueries({ queryKey: ['fires', 'current'] }));
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Start simulated fire?' }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole('region', { name: 'Fire simulation' })).not.toBeInTheDocument();
    expect(launcher()).not.toBeInTheDocument();
    expect(onFireStarted).not.toHaveBeenCalled();

    status = 'active';
    act(() => useAppStore.getState().showStartedFire(confirmedFire));
    await act(() => queryClient.invalidateQueries({ queryKey: ['fires', 'current'] }));
    expect(launcher()).not.toBeInTheDocument();

    status = 'idle';
    await act(() => queryClient.invalidateQueries({ queryKey: ['fires', 'current'] }));
    await waitFor(() => expect(launcher()).toBeEnabled());
    expect(screen.queryByText(/Ignition at longitude/)).not.toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(useAppStore.getState()).toMatchObject({
      activeFireSimulationId: confirmedFire.simulationId,
      activeFireIgnitionCellId: confirmedFire.ignitionCellId,
    });
    expect(onFireStarted).not.toHaveBeenCalled();
  });

  it('does not treat a discovery failure as an idle runner and retries the lookup', async () => {
    let available = false;
    let releaseDiscovery!: () => void;
    const nextDiscovery = new Promise<void>((resolve) => {
      releaseDiscovery = resolve;
    });
    server.use(
      http.get('/api/fires/current', async () => {
        if (available) {
          await nextDiscovery;
          return HttpResponse.json({ status: 'idle' });
        }
        return HttpResponse.json(
          { error: { code: 'INTERNAL_ERROR', message: 'Unavailable' } },
          { status: 503 },
        );
      }),
    );
    const user = userEvent.setup();
    renderControls();
    expect(
      await screen.findByText('Current fire could not be checked.', {}, { timeout: 3500 }),
    ).toBeVisible();
    expect(launcher()).toBeDisabled();
    available = true;
    const retry = screen.getByRole('button', { name: 'Retry fire discovery' });
    try {
      await user.click(retry);
      expect(retry).toBeDisabled();
      expect(retry).toHaveAttribute('aria-busy', 'true');
      expect(screen.getAllByText('Current fire could not be checked.')).toHaveLength(1);
      releaseDiscovery();
      await waitFor(() => expect(launcher()).toBeEnabled());
      expect(screen.queryByText('Current fire could not be checked.')).not.toBeInTheDocument();
    } finally {
      releaseDiscovery();
    }
  });

  it('closes a refused confirmation and discovers the existing fire without replaying the command', async () => {
    let occupied = false;
    let commands = 0;
    const onFireStarted = vi.fn();
    server.use(
      http.get('/api/fires/current', () =>
        HttpResponse.json(
          occupied ? { status: 'active', fire: confirmedFire } : { status: 'idle' },
        ),
      ),
      http.post('/api/fires', () => {
        commands += 1;
        occupied = true;
        return HttpResponse.json(
          { error: { code: 'CONFLICT', message: 'Occupied' } },
          { status: 409 },
        );
      }),
    );
    const user = userEvent.setup();
    renderControls({ onFireStarted });
    await openAndSelectLocation(user);
    await confirmIgnition(user);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A fire is already active or awaiting confirmation.',
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Start simulated fire?' }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole('region', { name: 'Fire simulation' })).not.toBeInTheDocument();
    await waitFor(() => expect(launcher()).not.toBeInTheDocument());
    expect(commands).toBe(1);
    expect(onFireStarted).not.toHaveBeenCalled();
  });

  it('loads the grid only when picking starts', async () => {
    let requestCount = 0;
    let releaseGrid: (() => void) | undefined;
    const pendingGrid = new Promise<void>((resolve) => {
      releaseGrid = resolve;
    });
    server.use(
      http.get('/api/fires/grid', async () => {
        requestCount += 1;
        await pendingGrid;
        return HttpResponse.json(grid);
      }),
    );
    const user = userEvent.setup();
    renderControls();

    await waitFor(() => expect(launcher()).toBeEnabled());
    expect(screen.queryByRole('region', { name: 'Fire simulation' })).not.toBeInTheDocument();
    expect(requestCount).toBe(0);

    try {
      await startPicking(user);
      const bar = screen.getByRole('region', { name: 'Fire simulation' });
      expect(within(bar).getByRole('status')).toHaveTextContent('Loading simulation grid...');
      await waitFor(() => expect(requestCount).toBe(1));
    } finally {
      releaseGrid?.();
    }

    expect(await screen.findByText('Click a land cell to ignite · Esc to cancel')).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Select test location' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Cancel selection' }));
    expect(screen.queryByRole('region', { name: 'Fire simulation' })).not.toBeInTheDocument();
    expect(launcher()).toBeEnabled();
    expect(requestCount).toBe(1);
  });

  it('reports an invalid location and leaves picking with Cancel or Esc', async () => {
    const user = userEvent.setup();
    renderControls();

    await startPicking(user);
    await user.click(await screen.findByRole('button', { name: 'Select test location' }));
    expect(await confirmation()).toBeVisible();

    await user.click(await screen.findByRole('button', { name: 'Reject test location' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Choose a land cell. Ignition on water is not allowed.',
    );
    expect(screen.queryByRole('dialog', { name: 'Start simulated fire?' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm ignition' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancel selection' }));
    expect(screen.queryByRole('button', { name: 'Select test location' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await startPicking(user);
    expect(await screen.findByRole('button', { name: 'Select test location' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Fire simulation' })).not.toBeInTheDocument();
    expect(launcher()).toBeEnabled();
  });

  it('keeps the centred confirmation and its edits when another cell is selected', async () => {
    const user = userEvent.setup();
    renderControls();

    await openAndSelectLocation(user);

    const dialog = await confirmation();
    expect(dialog).toHaveTextContent('Ignition at longitude -74.49975, latitude 46.20025.');
    const slider = await within(dialog).findByRole('slider', { name: /Temp\./ });
    fireEvent.change(slider, { target: { value: '24.5' } });

    await user.click(screen.getByRole('button', { name: 'Select second test location' }));
    expect(await confirmation()).toBe(dialog);
    expect(dialog).toHaveTextContent('Ignition at longitude -74.49925, latitude 46.20025.');
    expect(slider).toHaveValue('24.5');
  });

  it('prefills editable sliders and starts with the displayed weather', async () => {
    const customWeather: FireStartResponse['weather'] = {
      ...weatherSnapshot,
      temperature: 24.5,
      windSpeed: 32,
      windDirection: 180,
      sources: {
        temperature: 'custom',
        humidity: 'custom',
        wind: 'custom',
      },
    };
    const customFire = { ...confirmedFire, weather: customWeather };
    let receivedStart: unknown;
    server.use(
      http.post('/api/fires', async ({ request }) => {
        receivedStart = await request.json();
        return HttpResponse.json(customFire, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    const onFireStarted = vi.fn();
    renderControls({ onFireStarted });

    await openAndSelectLocation(user);
    const dialog = await confirmation();
    const confirmButton = within(dialog).getByRole('button', { name: 'Confirm ignition' });
    await within(dialog).findByRole('slider', { name: /Temp\./ });
    expect(within(dialog).getByText('18.5 °C')).toBeVisible();
    expect(within(dialog).getByText('45 %')).toBeVisible();
    expect(within(dialog).getByText('12 km/h')).toBeVisible();
    expect(within(dialog).getByText('270°', { exact: true })).toBeVisible();

    const temperatureSlider = within(dialog).getByRole('slider', { name: /Temp\./ });
    expect(temperatureSlider).toHaveAttribute('min', '-50');
    expect(temperatureSlider).toHaveAttribute('max', '60');
    fireEvent.change(temperatureSlider, { target: { value: '24.5' } });

    const windSpeedSlider = within(dialog).getByRole('slider', { name: /^Wind speed/ });
    expect(windSpeedSlider).toHaveAttribute('min', '0');
    expect(windSpeedSlider).toHaveAttribute('max', '200');
    fireEvent.change(windSpeedSlider, { target: { value: '32' } });
    const directionSlider = within(dialog).getByRole('slider', {
      name: 'Wind direction (degrees from north)',
    });
    directionSlider.focus();
    await user.keyboard('{Home}' + '{PageUp}'.repeat(18));
    expect(directionSlider).toHaveAttribute('aria-valuenow', '180');
    expect(within(dialog).getByText('180°', { selector: 'text' })).toBeVisible();

    await waitFor(() => expect(confirmButton).toBeEnabled());
    await user.click(confirmButton);
    await waitFor(() => expect(onFireStarted).toHaveBeenCalledWith(customFire));
    expect(receivedStart).toEqual({
      ignitionPoint,
      weatherSelection: {
        temperature: { source: 'custom', valueC: 24.5 },
        humidity: { source: 'custom', valuePercent: 45 },
        wind: { source: 'custom', speedKmh: 32, directionDegrees: 180 },
      } satisfies FireWeatherSelection,
    });
  });

  it('keeps the opening reference and edits when regional weather refreshes', async () => {
    let currentWeather = regionalWeather;
    server.use(http.get('/api/weather/current', () => HttpResponse.json(currentWeather)));
    const user = userEvent.setup();
    const { queryClient } = renderControls();

    await openAndSelectLocation(user);
    const dialog = await confirmation();
    const slider = await within(dialog).findByRole('slider', { name: /Temp\./ });
    fireEvent.change(slider, { target: { value: '24.5' } });

    currentWeather = { ...regionalWeather, temperature: 19.7, humidity: 55 };
    await act(() => queryClient.invalidateQueries({ queryKey: api.weather.current().queryKey }));

    expect(slider).toHaveValue('24.5');
    expect(within(dialog).getByRole('slider', { name: /Humidity/ })).toHaveValue('45');
  });

  it('shows a warning and an editable default when a regional value is missing', async () => {
    server.use(
      http.get('/api/weather/current', () =>
        HttpResponse.json({ ...regionalWeather, windDirection: null }),
      ),
    );
    const user = userEvent.setup();
    renderControls();

    await openAndSelectLocation(user);
    const dialog = await confirmation();
    expect(
      await within(dialog).findByText(/Some regional measurements are unavailable/),
    ).toBeVisible();
    expect(within(dialog).getByRole('slider', { name: /Wind direction/ })).toHaveAttribute(
      'aria-valuenow',
      '0',
    );
    expect(within(dialog).getByRole('button', { name: 'Confirm ignition' })).toBeEnabled();
  });

  it('shows the server weather error if a selected current measurement is unavailable at ignition', async () => {
    server.use(
      http.post('/api/fires', () =>
        HttpResponse.json(
          {
            error: {
              code: 'FIRE_WEATHER_UNAVAILABLE',
              message: 'Historical temperature is no longer available. Use a custom value.',
            },
          },
          { status: 422 },
        ),
      ),
    );
    const user = userEvent.setup();
    renderControls();

    await openAndSelectLocation(user);
    await confirmIgnition(user);

    expect(await within(await confirmation()).findByRole('alert')).toHaveTextContent(
      'Historical temperature is no longer available. Use a custom value.',
    );
  });

  it('waits for the regional weather before enabling ignition', async () => {
    let releaseWeather!: () => void;
    const pendingWeather = new Promise<void>((resolve) => {
      releaseWeather = resolve;
    });
    server.use(
      http.get('/api/weather/current', async () => {
        await pendingWeather;
        return HttpResponse.json(regionalWeather);
      }),
    );
    const user = userEvent.setup();
    renderControls();

    try {
      await openAndSelectLocation(user);
      const dialog = await confirmation();
      expect(within(dialog).getByText('Loading current regional weather…')).toBeVisible();
      expect(within(dialog).getByRole('button', { name: 'Confirm ignition' })).toBeDisabled();
    } finally {
      releaseWeather();
    }

    await waitFor(() =>
      expect(
        within(screen.getByRole('dialog', { name: 'Start simulated fire?' })).getByRole('button', {
          name: 'Confirm ignition',
        }),
      ).toBeEnabled(),
    );
  });

  it('does not send a fire start when confirmation is cancelled', async () => {
    let requestCount = 0;
    const onFireStarted = vi.fn();
    server.use(
      http.post('/api/fires', () => {
        requestCount += 1;
        return HttpResponse.json(confirmedFire, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderControls({ onFireStarted });

    await openAndSelectLocation(user);
    await user.click(within(await confirmation()).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog', { name: 'Start simulated fire?' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Fire simulation' })).not.toBeInTheDocument();
    expect(requestCount).toBe(0);
    expect(onFireStarted).not.toHaveBeenCalled();
  });

  it('prevents further actions while starting and confirms the fire only after the server response', async () => {
    let requestCount = 0;
    let active = false;
    let receivedBody: unknown;
    let releaseStart: (() => void) | undefined;
    const pendingStart = new Promise<void>((resolve) => {
      releaseStart = resolve;
    });
    const onFireStarted = vi.fn();
    server.use(
      http.get('/api/fires/current', () =>
        HttpResponse.json(
          active
            ? { status: 'active', fire: confirmedFire }
            : { status: requestCount > 0 ? 'starting' : 'idle' },
        ),
      ),
      http.post('/api/fires', async ({ request }) => {
        requestCount += 1;
        receivedBody = await request.json();
        await pendingStart;
        active = true;
        return HttpResponse.json(confirmedFire, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    const { queryClient } = renderControls({ onFireStarted });

    await openAndSelectLocation(user);

    try {
      await confirmIgnition(user);
      const dialog = await confirmation();
      const startingButton = await within(dialog).findByRole('button', {
        name: 'Starting fire...',
      });
      await waitFor(() => expect(requestCount).toBe(1));
      expect(startingButton).toBeDisabled();
      expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled();
      // The chosen cell is final while the start is pending: no other cell can be picked.
      expect(
        screen.queryByRole('button', { name: 'Select test location' }),
      ).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Cancel selection' })).toBeDisabled();
      expect(launcher()).not.toBeInTheDocument();
      expect(onFireStarted).not.toHaveBeenCalled();
      // Discovery seeing "starting" keeps our pending confirmation open.
      await act(() => queryClient.invalidateQueries({ queryKey: ['fires', 'current'] }));
      expect(await confirmation()).toHaveTextContent('-74.49975');
      await user.click(startingButton);
      expect(requestCount).toBe(1);
    } finally {
      releaseStart?.();
    }

    await waitFor(() => expect(onFireStarted).toHaveBeenCalledWith(confirmedFire));
    expect(screen.queryByRole('dialog', { name: 'Start simulated fire?' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Fire simulation' })).not.toBeInTheDocument();
    expect(onFireStarted).toHaveBeenCalledTimes(1);
    expect(receivedBody).toEqual({
      ignitionPoint,
      weatherSelection: {
        temperature: { source: 'custom', valueC: 18.5 },
        humidity: { source: 'custom', valuePercent: 45 },
        wind: { source: 'custom', speedKmh: 12, directionDegrees: 270 },
      },
    });
    expect(requestCount).toBe(1);
  });

  it('asks for another location when the server rejects the selected cell', async () => {
    const onFireStarted = vi.fn();
    server.use(
      http.post('/api/fires', () =>
        HttpResponse.json(
          { error: { code: 'INVALID_IGNITION_LOCATION', message: 'Invalid location' } },
          { status: 422 },
        ),
      ),
    );
    const user = userEvent.setup();
    renderControls({ onFireStarted });

    await openAndSelectLocation(user);
    await confirmIgnition(user);

    expect(await within(await confirmation()).findByRole('alert')).toHaveTextContent(
      'The selected location cannot be used. Choose another cell.',
    );
    // Choosing another cell clears the error.
    await user.click(screen.getByRole('button', { name: 'Select test location' }));
    expect(within(await confirmation()).queryByRole('alert')).not.toBeInTheDocument();
    expect(onFireStarted).not.toHaveBeenCalled();
  });

  it('reports that the fire start could not be confirmed when the runner is unavailable', async () => {
    const onFireStarted = vi.fn();
    server.use(
      http.post('/api/fires', () =>
        HttpResponse.json(
          { error: { code: 'INTERNAL_ERROR', message: 'Runner unavailable' } },
          { status: 503 },
        ),
      ),
    );
    const user = userEvent.setup();
    renderControls({ onFireStarted });

    await openAndSelectLocation(user);
    await confirmIgnition(user);

    const dialog = await confirmation();
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'The fire runner is temporarily unavailable. The fire start could not be confirmed.',
    );
    expect(within(dialog).getByRole('button', { name: 'Confirm ignition' })).toBeDisabled();
    expect(screen.getByRole('region', { name: 'Fire simulation' })).toBeVisible();
    expect(onFireStarted).not.toHaveBeenCalled();
  });

  it('keeps an uncertain network outcome from being confirmed or retried automatically', async () => {
    let requestCount = 0;
    const onFireStarted = vi.fn();
    server.use(
      http.post('/api/fires', () => {
        requestCount += 1;
        return HttpResponse.error();
      }),
    );
    const user = userEvent.setup();
    renderControls({ onFireStarted });

    await openAndSelectLocation(user);
    await confirmIgnition(user);

    const dialog = await confirmation();
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'The fire start could not be confirmed. Verify the simulation before trying again.',
    );
    const confirmButton = within(dialog).getByRole('button', { name: 'Confirm ignition' });
    expect(confirmButton).toBeDisabled();
    await user.click(confirmButton);
    expect(requestCount).toBe(1);
    expect(onFireStarted).not.toHaveBeenCalled();
  });

  it('retries loading the grid after an error', async () => {
    let requestCount = 0;
    server.use(
      http.get('/api/fires/grid', () => {
        requestCount += 1;
        return requestCount <= 3
          ? HttpResponse.json(
              { error: { code: 'INTERNAL_ERROR', message: 'Grid unavailable' } },
              { status: 500 },
            )
          : HttpResponse.json(grid);
      }),
    );
    const user = userEvent.setup();
    renderControls();

    await startPicking(user);
    expect(await screen.findByRole('alert', {}, { timeout: 3500 })).toHaveTextContent(
      'Simulation grid could not be loaded.',
    );
    await user.click(screen.getByRole('button', { name: 'Retry grid loading' }));

    expect(await screen.findByRole('button', { name: 'Select test location' })).toBeVisible();
    expect(requestCount).toBe(4);
  });

  it('restores map selection after retrying a failed grid display', async () => {
    const user = userEvent.setup();
    renderControls();

    await startPicking(user);
    await screen.findByRole('button', { name: 'Select test location' });
    await user.click(screen.getByRole('button', { name: 'Fail test map display' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Simulation grid could not be displayed.',
    );
    expect(screen.queryByRole('button', { name: 'Select test location' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Retry map display' }));

    expect(await screen.findByRole('button', { name: 'Select test location' })).toBeVisible();
    expect(screen.queryByText('Simulation grid could not be displayed.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry map display' })).not.toBeInTheDocument();
  });

  it('informs the operator when the grid has no cells', async () => {
    let requestCount = 0;
    let releaseGrid!: () => void;
    const nextGrid = new Promise<void>((resolve) => {
      releaseGrid = resolve;
    });
    server.use(
      http.get('/api/fires/grid', async () => {
        requestCount += 1;
        if (requestCount === 1) return HttpResponse.json({ cells: [] });
        await nextGrid;
        return HttpResponse.json(grid);
      }),
    );
    const user = userEvent.setup();
    renderControls();

    await startPicking(user);

    expect(await screen.findByText('No simulation cells are available.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Select test location' })).not.toBeInTheDocument();
    const retry = screen.getByRole('button', { name: 'Retry grid loading' });
    try {
      await user.click(retry);
      expect(retry).toBeDisabled();
      expect(retry).toHaveAttribute('aria-busy', 'true');
      expect(screen.getAllByText('No simulation cells are available.')).toHaveLength(1);
      releaseGrid();
      expect(await screen.findByRole('button', { name: 'Select test location' })).toBeVisible();
      expect(screen.queryByText('No simulation cells are available.')).not.toBeInTheDocument();
      expect(requestCount).toBe(2);
    } finally {
      releaseGrid();
    }
  });

  it('informs the operator when map selection is unavailable', async () => {
    renderControls({ map: null });

    expect(await screen.findByText('Map selection is unavailable.')).toBeVisible();
    expect(launcher()).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Select test location' })).not.toBeInTheDocument();
  });
});
