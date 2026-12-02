import { beforeEach, describe, expect, it, vi } from 'vitest';
import { placeCall } from '../phone';

type Listener = () => void;

class FakeEmitter {
  listeners = new Map<string, Listener>();
  on(event: string, listener: Listener) {
    this.listeners.set(event, listener);
    return this;
  }
  emit(event: string) {
    this.listeners.get(event)?.();
  }
}

class FakeCall extends FakeEmitter {
  disconnect = vi.fn(() => this.emit('disconnect'));
  sendDigits = vi.fn();
}

const sdk = vi.hoisted(() => ({
  devices: [] as Array<{ token: string; destroy: ReturnType<typeof vi.fn> }>,
  connect: vi.fn(),
}));

vi.mock('@twilio/voice-sdk', () => ({
  Device: class extends FakeEmitter {
    destroy = vi.fn();
    connect = sdk.connect;
    constructor(public token: string) {
      super();
      sdk.devices.push(this);
    }
  },
}));

function handlers() {
  return { onConnected: vi.fn(), onEnded: vi.fn(), onFailed: vi.fn() };
}

beforeEach(() => {
  sdk.devices.length = 0;
  sdk.connect.mockReset();
});

describe('placeCall', () => {
  it('dials the number with the token and reports the call until it ends', async () => {
    const call = new FakeCall();
    sdk.connect.mockResolvedValue(call);
    const callHandlers = handlers();

    const phoneCall = await placeCall('voice-token', '+15145550123', callHandlers);

    expect(sdk.devices[0].token).toBe('voice-token');
    expect(sdk.connect).toHaveBeenCalledWith({ params: { To: '+15145550123' } });

    call.emit('accept');
    expect(callHandlers.onConnected).toHaveBeenCalled();

    phoneCall.sendDigits('5');
    expect(call.sendDigits).toHaveBeenCalledWith('5');

    phoneCall.hangUp();
    call.emit('disconnect');
    expect(callHandlers.onEnded).toHaveBeenCalledTimes(1);
    expect(sdk.devices[0].destroy).toHaveBeenCalledTimes(1);
  });

  it('reports a failure once, even when the call disconnects afterwards', async () => {
    const call = new FakeCall();
    sdk.connect.mockResolvedValue(call);
    const callHandlers = handlers();
    await placeCall('voice-token', '+15145550123', callHandlers);

    call.emit('error');
    call.emit('disconnect');

    expect(callHandlers.onFailed).toHaveBeenCalledTimes(1);
    expect(callHandlers.onEnded).not.toHaveBeenCalled();
  });

  it('rejects and releases the device when the call cannot start', async () => {
    const permissionDenied = new Error('Permission denied');
    sdk.connect.mockRejectedValue(permissionDenied);

    await expect(placeCall('voice-token', '+15145550123', handlers())).rejects.toBe(
      permissionDenied,
    );
    expect(sdk.devices[0].destroy).toHaveBeenCalled();
  });
});
