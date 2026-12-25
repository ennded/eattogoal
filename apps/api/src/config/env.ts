import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  WEB_ORIGIN: z.string().url('WEB_ORIGIN must be a valid URL'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  OTP_SECRET: z.string().min(16, 'OTP_SECRET must be at least 16 characters'),
  GOOGLE_CLIENT_ID: z.string().optional(),
  // Android OAuth client ID. Google ID tokens whose audience is this ID are accepted too (mobile login).
  GOOGLE_ANDROID_CLIENT_ID: z.string().optional(),
  // 64-char hex = 32 bytes for AES-256-GCM. Use: openssl rand -hex 32
  HEALTH_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'HEALTH_ENCRYPTION_KEY must be a 64-character hex string (32 bytes)'),
  // Instamart cart fill. Off unless set to "true".
  INSTAMART_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  // "mock" is a fake Swiggy for development and tests. Production refuses it.
  INSTAMART_CLIENT: z.enum(['swiggy', 'mock']).default('mock'),
  // Lets users place REAL Swiggy orders from the app, after they confirm. Off unless set to "true".
  INSTAMART_CHECKOUT_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  // Encrypts the Swiggy tokens. 64-char hex = 32 bytes. Use: openssl rand -hex 32
  INSTAMART_TOKEN_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'INSTAMART_TOKEN_KEY must be a 64-character hex string (32 bytes)')
    .optional(),
  SWIGGY_BASE_URL: z.string().url().default('https://mcp.swiggy.com'),
  // This API's callback, exactly as registered with Swiggy, e.g. http://localhost:4000/api/v1/instamart/callback
  SWIGGY_REDIRECT_URI: z.string().url().optional(),
}).superRefine((env, ctx) => {
  if (!env.INSTAMART_ENABLED) return;
  if (!env.INSTAMART_TOKEN_KEY) ctx.addIssue({ code: 'custom', path: ['INSTAMART_TOKEN_KEY'], message: 'INSTAMART_TOKEN_KEY is required when INSTAMART_ENABLED=true' });
  if (!env.SWIGGY_REDIRECT_URI) ctx.addIssue({ code: 'custom', path: ['SWIGGY_REDIRECT_URI'], message: 'SWIGGY_REDIRECT_URI is required when INSTAMART_ENABLED=true' });
  if (env.NODE_ENV === 'production' && env.INSTAMART_CLIENT === 'mock') {
    ctx.addIssue({ code: 'custom', path: ['INSTAMART_CLIENT'], message: 'The mock Instamart client cannot be used in production' });
  }
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }

  return result.data;
}
