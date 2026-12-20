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
