// Twilio boundary in the browser: the only file that knows the Voice SDK. The SDK is loaded
// on the first call so it stays out of the initial bundle.

export interface CallHandlers {
  onConnected: () => void;
  onEnded: () => void;
  onFailed: () => void;
}

export interface PhoneCall {
  hangUp: () => void;
  sendDigits: (digits: string) => void;
}

// Places a call through the TwiML App, which dials `number`. Audio uses the operator's
// microphone and speakers (WebRTC). Rejects when the call cannot start.
export async function placeCall(
  token: string,
  number: string,
  handlers: CallHandlers,
): Promise<PhoneCall> {
  const { Device } = await import('@twilio/voice-sdk');
  const device = new Device(token);
  let finished = false;
  const finish = (handler: () => void) => {
    if (finished) return;
    finished = true;
    device.destroy();
    handler();
  };

  device.on('error', () => finish(handlers.onFailed));

  try {
    const call = await device.connect({ params: { To: number } });
    call.on('accept', () => handlers.onConnected());
    call.on('disconnect', () => finish(handlers.onEnded));
    call.on('cancel', () => finish(handlers.onEnded));
    call.on('error', () => finish(handlers.onFailed));
    return {
      hangUp: () => call.disconnect(),
      sendDigits: (digits) => call.sendDigits(digits),
    };
  } catch (error) {
    finished = true;
    device.destroy();
    throw error;
  }
}
