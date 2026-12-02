import crypto from 'node:crypto';
import { getUnixTime } from 'date-fns';
import type { Config } from '../../platform/config/index.js';

// Twilio boundary: the only file that knows Twilio's credentials and token format.

export interface TelephonyCredentials {
  accountSid: string;
  apiKeySid: string;
  apiKeySecret: string;
  twimlAppSid: string;
}

const TOKEN_TTL_SECONDS = 3600;
const OPERATOR_IDENTITY = 'spyro-operator';

// Telephony is available only when every credential is set.
export function getTelephonyCredentials(config: Config): TelephonyCredentials | null {
  const { twilioAccountSid, twilioApiKeySid, twilioApiKeySecret, twilioTwimlAppSid } = config;
  if (!twilioAccountSid || !twilioApiKeySid || !twilioApiKeySecret || !twilioTwimlAppSid) {
    return null;
  }
  return {
    accountSid: twilioAccountSid,
    apiKeySid: twilioApiKeySid,
    apiKeySecret: twilioApiKeySecret,
    twimlAppSid: twilioTwimlAppSid,
  };
}

function base64Url(value: string | Buffer): string {
  return Buffer.from(value).toString('base64url');
}

// Twilio access token (HS256 JWT) allowing the browser to place outgoing calls through the
// TwiML App, which dials the `To` number. Signed locally: no request to Twilio.
// https://www.twilio.com/docs/iam/access-tokens
export function createVoiceToken(credentials: TelephonyCredentials, now: Date): string {
  const issuedAt = getUnixTime(now);
  const header = { alg: 'HS256', typ: 'JWT', cty: 'twilio-fpa;v=1' };
  const payload = {
    jti: `${credentials.apiKeySid}-${issuedAt}`,
    iss: credentials.apiKeySid,
    sub: credentials.accountSid,
    iat: issuedAt,
    exp: issuedAt + TOKEN_TTL_SECONDS,
    grants: {
      identity: OPERATOR_IDENTITY,
      voice: { outgoing: { application_sid: credentials.twimlAppSid } },
    },
  };
  const unsigned = `${base64Url(JSON.stringify(header))}.${base64Url(JSON.stringify(payload))}`;
  const signature = crypto
    .createHmac('sha256', credentials.apiKeySecret)
    .update(unsigned)
    .digest('base64url');
  return `${unsigned}.${signature}`;
}
