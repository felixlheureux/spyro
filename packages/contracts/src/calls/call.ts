import { isValidPhoneNumber } from 'libphonenumber-js';
import { z } from 'zod';

// E.164 ("+", country code and number, e.g. +15145550123), and a number that exists in its
// country's numbering plan (length and prefixes), checked with libphonenumber metadata.
export const PhoneNumberSchema = z
  .string()
  .regex(/^\+[1-9]\d{1,14}$/, 'Use the international format: + then the country code')
  .refine((number) => isValidPhoneNumber(number), 'Not a valid phone number');

export const CallRequestSchema = z.object({
  number: PhoneNumberSchema,
});
export type CallRequest = z.infer<typeof CallRequestSchema>;

// `failed`: the call could not be started (telephony not configured).
export const CallStatusSchema = z.enum(['started', 'failed']);
export type CallStatus = z.infer<typeof CallStatusSchema>;

export const CallRecordSchema = z.object({
  id: z.uuid(),
  number: PhoneNumberSchema,
  status: CallStatusSchema,
  calledAt: z.iso.datetime(),
});
export type CallRecord = z.infer<typeof CallRecordSchema>;

// The browser places the call with a short-lived voice token; the server never relays audio.
export const CallStartResponseSchema = z.object({
  call: CallRecordSchema,
  token: z.string().min(1),
});
export type CallStartResponse = z.infer<typeof CallStartResponseSchema>;
