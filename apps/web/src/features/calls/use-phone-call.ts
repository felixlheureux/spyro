import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api, ApiError } from '@/api';
import { placeCall, type PhoneCall } from './phone';

export type CallPhase =
  | { name: 'idle' }
  | { name: 'calling' }
  | { name: 'in-call'; connectedAt: number }
  // `duration` (ms) is null when the call never connected.
  | { name: 'ended'; duration: number | null }
  // `not-connected`: telephony is not configured on the server.
  | { name: 'failed'; reason: 'not-connected' | 'call-failed' };

function failureReason(error: unknown) {
  return error instanceof ApiError && error.code === 'TELEPHONY_NOT_CONFIGURED'
    ? 'not-connected'
    : 'call-failed';
}

export function usePhoneCall() {
  const [phase, setPhase] = useState<CallPhase>({ name: 'idle' });
  const { mutateAsync: requestCall } = useMutation(api.calls.start());
  const callRef = useRef<PhoneCall | null>(null);
  // Each attempt has a number, so a late answer from an abandoned attempt is ignored.
  const attemptRef = useRef(0);

  const call = async (number: string) => {
    const attempt = ++attemptRef.current;
    const isCurrent = () => attempt === attemptRef.current;
    let connectedAt: number | null = null;
    setPhase({ name: 'calling' });

    try {
      const { token } = await requestCall(number);
      if (!isCurrent()) return;

      const phoneCall = await placeCall(token, number, {
        onConnected: () => {
          if (!isCurrent()) return;
          connectedAt = Date.now();
          setPhase({ name: 'in-call', connectedAt });
        },
        onEnded: () => {
          if (!isCurrent()) return;
          callRef.current = null;
          setPhase({ name: 'ended', duration: connectedAt && Date.now() - connectedAt });
        },
        onFailed: () => {
          if (!isCurrent()) return;
          callRef.current = null;
          setPhase({ name: 'failed', reason: 'call-failed' });
        },
      });

      if (isCurrent()) callRef.current = phoneCall;
      else phoneCall.hangUp();
    } catch (error) {
      if (isCurrent()) setPhase({ name: 'failed', reason: failureReason(error) });
    }
  };

  const hangUp = () => {
    if (callRef.current) {
      // The disconnect event moves the call to `ended`.
      callRef.current.hangUp();
      return;
    }
    // Still connecting: abandon the attempt.
    attemptRef.current++;
    setPhase({ name: 'ended', duration: null });
  };

  const sendDigits = (digits: string) => callRef.current?.sendDigits(digits);

  const reset = () => {
    if (callRef.current) return;
    attemptRef.current++;
    setPhase({ name: 'idle' });
  };

  // A call never outlives the dialer.
  useEffect(() => () => callRef.current?.hangUp(), []);

  return { phase, call, hangUp, sendDigits, reset };
}
