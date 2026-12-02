import { z } from 'zod';

// An empty value in .env means "not set": telephony is optional.
const optionalSecret = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z.string().optional(),
);

export const ConfigSchema = z.object({
  nodeEnv: z.enum(['development', 'test', 'production']).default('development'),
  port: z.coerce.number().int().positive().default(8080),
  logLevel: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  databaseUrl: z.string().default('postgresql://spyro:spyro@localhost:5432/spyro'),
  fireRunnerBaseUrl: z.url().default('http://localhost:8081'),
  twilioAccountSid: optionalSecret,
  twilioApiKeySid: optionalSecret,
  twilioApiKeySecret: optionalSecret,
  twilioTwimlAppSid: optionalSecret,
});

export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  if (env === process.env) {
    try {
      process.loadEnvFile?.();
    } catch {
      try {
        process.loadEnvFile?.('../../.env');
      } catch {
        // Fallback to existing process.env
      }
    }
  }

  return ConfigSchema.parse({
    nodeEnv: env.NODE_ENV,
    port: env.API_PORT,
    logLevel: env.LOG_LEVEL,
    databaseUrl: env.DATABASE_URL,
    fireRunnerBaseUrl: env.FIRE_RUNNER_BASE_URL,
    twilioAccountSid: env.TWILIO_ACCOUNT_SID,
    twilioApiKeySid: env.TWILIO_API_KEY_SID,
    twilioApiKeySecret: env.TWILIO_API_KEY_SECRET,
    twilioTwimlAppSid: env.TWILIO_TWIML_APP_SID,
  });
}
