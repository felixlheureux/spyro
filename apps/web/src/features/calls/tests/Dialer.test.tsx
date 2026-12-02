import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CallRecord } from '@spyro/contracts';
import { renderWithClient } from '../../../test/test-utils';
import { useAppStore } from '@/store/app-store';
import { DEFAULT_PREFERENCES, usePreferencesStore } from '@/store/preferences-store';
import { CallButton } from '../CallButton';
import { Dialer } from '../Dialer';
import { placeCall, type CallHandlers } from '../phone';

vi.mock('../phone', () => ({ placeCall: vi.fn() }));

const placeCallMock = vi.mocked(placeCall);
const phoneCall = { hangUp: vi.fn(), sendDigits: vi.fn() };
let handlers: CallHandlers;

const startedCall: CallRecord = {
  id: '6f1c2c7e-1c1a-4d8e-9a4b-2f3d4e5f6a7b',
  number: '+15145550123',
  status: 'started',
  calledAt: '2026-11-26T15:00:00.000Z',
};

function json(status: number, body: unknown) {
  return { ok: status < 400, status, json: async () => body };
}

// `startResponse` answers POST /api/calls; GET /api/calls returns `history`.
function stubApi(startResponse: ReturnType<typeof json>, history: CallRecord[] = []) {
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === 'POST' ? startResponse : json(200, history),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const configured = () => json(201, { call: startedCall, token: 'voice-token' });
const notConfigured = () =>
  json(503, {
    error: { code: 'TELEPHONY_NOT_CONFIGURED', message: 'Phone (VoIP) service not connected.' },
  });

function renderDialer() {
  useAppStore.setState({ isDialerOpen: true });
  return renderWithClient(
    <>
      <button type="button">Map control</button>
      <CallButton />
      <Dialer />
    </>,
  );
}

const dialer = () => screen.getByRole('dialog', { name: 'Phone' });
const numberField = () => screen.getByRole('textbox', { name: 'Phone number' });
// The top bar also has a Call button: this is the dialer's.
const callButton = () => within(dialer()).getByRole('button', { name: 'Call' });
const status = () => screen.getByRole('status');
const keypad = () => within(screen.getByRole('group', { name: 'Keypad' }));

async function dial(number: string) {
  const user = userEvent.setup();
  for (const key of number) await user.click(keypad().getByRole('button', { name: key }));
  return user;
}

async function startCall() {
  const user = userEvent.setup();
  await user.type(numberField(), '+15145550123');
  await user.click(callButton());
  return user;
}

beforeEach(() => {
  usePreferencesStore.setState(DEFAULT_PREFERENCES);
  placeCallMock.mockReset();
  placeCallMock.mockImplementation(async (_token, _number, callHandlers) => {
    handlers = callHandlers;
    return phoneCall;
  });
  phoneCall.hangUp.mockReset();
  phoneCall.sendDigits.mockReset();
});

afterEach(() => {
  useAppStore.setState({ isDialerOpen: false });
  vi.unstubAllGlobals();
});

describe('Dialer', () => {
  it('opens and closes from the top bar Call button', async () => {
    stubApi(configured());
    renderDialer();
    const toggle = screen.getByRole('button', { name: 'Call', expanded: true });

    await userEvent.setup().click(toggle);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await userEvent.setup().click(toggle);
    expect(dialer()).toBeVisible();
  });

  it('builds the number from the keypad and only allows a valid international number', async () => {
    stubApi(configured());
    renderDialer();
    // A few keypad presses, the rest typed: every key behaves the same.
    const user = await dial('15');
    await user.type(numberField(), '145550123');

    expect(numberField()).toHaveValue('15145550123');
    expect(callButton()).toBeDisabled();
    expect(
      screen.getByText('Use the international format: + then the country code'),
    ).toBeInTheDocument();
    expect(numberField()).toBeInvalid();

    // Delete is the keypad's bottom-right key.
    const keys = keypad().getAllByRole('button');
    expect(keys.at(-1)).toHaveAccessibleName('Delete last digit');
    await user.click(keys.at(-1)!);
    expect(numberField()).toHaveValue('1514555012');
    await user.clear(numberField());
    await dial('+1');
    await user.type(numberField(), '5145550123');

    expect(numberField()).toHaveValue('+15145550123');
    expect(callButton()).toBeEnabled();
    expect(numberField()).toBeValid();
    // Tones only exist during a call.
    expect(keypad().queryByRole('button', { name: '#' })).not.toBeInTheDocument();
  });

  it('refuses a number that does not exist in its country', async () => {
    stubApi(configured());
    renderDialer();
    const user = userEvent.setup();

    await user.type(numberField(), '+1514555012{Enter}');

    expect(screen.getByText('Not a valid phone number')).toBeInTheDocument();
    expect(callButton()).toBeDisabled();
    expect(placeCallMock).not.toHaveBeenCalled();
    expect(vi.mocked(fetch)).not.toHaveBeenCalledWith('/api/calls', expect.anything());
  });

  it('cleans a typed or pasted number', async () => {
    stubApi(configured());
    renderDialer();

    await userEvent.setup().type(numberField(), '+1 (514) 555-0123');

    expect(numberField()).toHaveValue('+15145550123');
  });

  it('says the phone service is not connected, then retries or closes', async () => {
    const fetchMock = stubApi(notConfigured());
    renderDialer();
    const user = await startCall();

    await waitFor(() => expect(status()).toHaveTextContent('Phone (VoIP) service not connected'));
    expect(status()).toHaveTextContent('Calling is not configured on the server.');
    expect(placeCallMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(2),
    );
    await waitFor(() => expect(status()).toHaveTextContent('Phone (VoIP) service not connected'));

    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows calling, in call and ended views, sends tones and hangs up', async () => {
    const fetchMock = stubApi(configured());
    renderDialer();
    const user = await startCall();

    await waitFor(() =>
      expect(placeCallMock).toHaveBeenCalledWith('voice-token', '+15145550123', expect.anything()),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/calls',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ number: '+15145550123' }) }),
    );
    expect(status()).toHaveTextContent('Calling…');
    expect(within(dialer()).getByText('+15145550123')).toBeInTheDocument();

    act(() => handlers.onConnected());
    expect(status()).toHaveTextContent('In call00:00');

    await user.click(screen.getByRole('button', { name: 'Keypad' }));
    await user.click(
      within(screen.getByRole('group', { name: 'Tones' })).getByRole('button', { name: '#' }),
    );
    expect(phoneCall.sendDigits).toHaveBeenCalledWith('#');

    await user.click(screen.getByRole('button', { name: 'Hang up' }));
    expect(phoneCall.hangUp).toHaveBeenCalled();
    act(() => handlers.onEnded());

    expect(status()).toHaveTextContent('Call ended');
    expect(status()).toHaveTextContent('Duration 00:00');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Dial another number' }));
    expect(numberField()).toHaveValue('+15145550123');
  });

  it('offers a retry when the call fails', async () => {
    stubApi(configured());
    renderDialer();
    const user = await startCall();
    await waitFor(() => expect(placeCallMock).toHaveBeenCalledTimes(1));

    act(() => handlers.onFailed());
    expect(status()).toHaveTextContent('Call failed');

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(placeCallMock).toHaveBeenCalledTimes(2));
    expect(status()).toHaveTextContent('Calling…');
  });

  it('reports a call that cannot start in the browser', async () => {
    stubApi(configured());
    placeCallMock.mockRejectedValue(new Error('Microphone permission denied'));
    renderDialer();

    await startCall();

    await waitFor(() => expect(status()).toHaveTextContent('Call failed'));
  });

  it('abandons a call hung up while it is still connecting', async () => {
    let answer: (response: ReturnType<typeof json>) => void = () => {};
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) =>
        init?.method === 'POST'
          ? new Promise((resolve) => (answer = resolve))
          : Promise.resolve(json(200, [])),
      ),
    );
    renderDialer();
    const user = await startCall();

    await user.click(screen.getByRole('button', { name: 'Hang up' }));
    expect(status()).toHaveTextContent('The call did not connect');
    await act(async () => answer(configured()));

    expect(placeCallMock).not.toHaveBeenCalled();
    expect(status()).toHaveTextContent('Call ended');
  });

  it('keeps an ongoing call while the phone is hidden', async () => {
    stubApi(configured());
    renderDialer();
    const user = await startCall();
    await waitFor(() => expect(placeCallMock).toHaveBeenCalled());
    act(() => handlers.onConnected());

    await user.click(screen.getByRole('button', { name: 'Close phone' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(phoneCall.hangUp).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Call' }));
    expect(status()).toHaveTextContent('In call');
  });

  it('keeps the rest of the page usable while it is open', async () => {
    stubApi(configured());
    renderDialer();
    const onMapControl = vi.fn();
    screen.getByRole('button', { name: 'Map control' }).addEventListener('click', onMapControl);

    await userEvent.setup().click(screen.getByRole('button', { name: 'Map control' }));

    expect(onMapControl).toHaveBeenCalled();
    expect(dialer()).toHaveAttribute('aria-modal', 'false');
    expect(dialer()).toBeVisible();
  });

  it('lists past calls in the History tab and redials one', async () => {
    stubApi(configured(), [
      startedCall,
      { ...startedCall, id: crypto.randomUUID(), number: '+15145550999', status: 'failed' },
    ]);
    renderDialer();
    const user = userEvent.setup();

    await user.click(screen.getByRole('tab', { name: 'History' }));
    const history = await screen.findByRole('list', { name: 'Call history' });
    expect(within(history).getByText('+15145550999')).toBeInTheDocument();
    expect(within(history).getByText('Failed')).toBeInTheDocument();
    expect(within(history).getByText('Started')).toBeInTheDocument();

    await user.click(screen.getByTitle('Call +15145550123 again'));
    expect(numberField()).toHaveValue('+15145550123');
  });

  it('shows an empty or unavailable history', async () => {
    stubApi(configured());
    renderDialer();

    await userEvent.setup().click(screen.getByRole('tab', { name: 'History' }));

    expect(await screen.findByText('No calls yet')).toBeInTheDocument();
  });

  it('opens centred, is dragged by its header inside the window and remembers its place', () => {
    stubApi(configured());
    renderDialer();
    const header = screen.getByTitle('Drag to move');
    // jsdom window: 1024 × 768 and no layout (size 0): the centre is the panel's corner.
    expect(dialer()).toHaveStyle({ left: '512px', top: '384px' });

    fireEvent.pointerDown(header, { button: 0, clientX: 520, clientY: 390, pointerId: 1 });
    fireEvent.pointerMove(header, { clientX: 420, clientY: 490, pointerId: 1 });
    expect(dialer()).toHaveStyle({ left: '412px', top: '484px' });
    fireEvent.pointerUp(header, { clientX: 420, clientY: 490, pointerId: 1 });

    expect(usePreferencesStore.getState().dialerPosition).toEqual({ x: 412, y: 484 });

    fireEvent.pointerDown(header, { button: 0, clientX: 420, clientY: 490, pointerId: 1 });
    fireEvent.pointerUp(header, { clientX: -5000, clientY: -5000, pointerId: 1 });
    expect(usePreferencesStore.getState().dialerPosition).toEqual({ x: 8, y: 8 });
    expect(dialer()).toHaveStyle({ left: '8px', top: '8px' });
  });
});
