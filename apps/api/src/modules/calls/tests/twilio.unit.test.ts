import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ConfigSchema } from '../../../platform/config/index.js';
import { createVoiceToken, getTelephonyCredentials } from '../twilio.js';

const credentials = {
  accountSid: 'AC00000000000000000000000000000000',
  apiKeySid: 'SK00000000000000000000000000000000',
  apiKeySecret: 'test-secret',
  twimlAppSid: 'AP00000000000000000000000000000000',
};

function decode(part: string) {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
}

describe('getTelephonyCredentials', () => {
  it('is unavailable until every credential is set', () => {
    expect(getTelephonyCredentials(ConfigSchema.parse({}))).toBeNull();
    expect(
      getTelephonyCredentials(
        ConfigSchema.parse({
          twilioAccountSid: credentials.accountSid,
          twilioApiKeySid: credentials.apiKeySid,
          twilioApiKeySecret: '',
          twilioTwimlAppSid: credentials.twimlAppSid,
        }),
      ),
    ).toBeNull();
  });

  it('returns the credentials when they are all set', () => {
    const config = ConfigSchema.parse({
      twilioAccountSid: credentials.accountSid,
      twilioApiKeySid: credentials.apiKeySid,
      twilioApiKeySecret: credentials.apiKeySecret,
      twilioTwimlAppSid: credentials.twimlAppSid,
    });
    expect(getTelephonyCredentials(config)).toEqual(credentials);
  });
});

describe('createVoiceToken', () => {
  it('signs a one-hour token allowing outgoing calls through the TwiML App', () => {
    const token = createVoiceToken(credentials, new Date('2026-11-26T15:00:00.000Z'));
    const [header, payload, signature] = token.split('.');

    expect(decode(header)).toEqual({ alg: 'HS256', typ: 'JWT', cty: 'twilio-fpa;v=1' });
    expect(decode(payload)).toEqual({
      jti: `${credentials.apiKeySid}-1795705200`,
      iss: credentials.apiKeySid,
      sub: credentials.accountSid,
      iat: 1795705200,
      exp: 1795708800,
      grants: {
        identity: 'spyro-operator',
        voice: { outgoing: { application_sid: credentials.twimlAppSid } },
      },
    });
    const expected = crypto
      .createHmac('sha256', credentials.apiKeySecret)
      .update(`${header}.${payload}`)
      .digest('base64url');
    expect(signature).toBe(expected);
  });
});
