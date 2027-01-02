import { BlockList, isIP } from 'node:net';
import { z } from 'zod';

const SECRETS = ['JWT_SECRET', 'JWT_REFRESH_SECRET', 'OTP_SECRET'] as const;
/** Production refuses the placeholders of .env.example in these. */
const NO_PLACEHOLDER = [...SECRETS, 'MONGODB_URI', 'GOOGLE_CLIENT_ID', 'GOOGLE_ANDROID_CLIENT_ID', 'HEALTH_ENCRYPTION_KEY', 'INSTAMART_TOKEN_KEY'] as const;
const PLACEHOLDER = /change-me|your-|<[^>]*>/i;

const privateNetworks = new BlockList();
for (const [network, prefix] of [['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16]] as const) privateNetworks.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of [['::1', 128], ['fc00::', 7], ['fe80::', 10]] as const) privateNetworks.addSubnet(network, prefix, 'ipv6');

/** This computer or a home or office network. A name other than localhost can be public, so it does not count. */
function isLocalOrigin(origin: string): boolean {
  const host = new URL(origin).hostname.replace(/^\[|\]$/g, '');
  const version = isIP(host);
  return host === 'localhost' || (version !== 0 && privateNetworks.check(host, version === 6 ? 'ipv6' : 'ipv4'));
}

const envSchema = z.object({
  // No default: a host that forgets it must not run as development.
  NODE_ENV: z.enum(['development', 'test', 'production'], 'NODE_ENV must be set to development, test or production'),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  WEB_ORIGIN: z.string().url('WEB_ORIGIN must be a valid URL'),
  // How many proxies (load balancers) stand in front of the API. 0: none, and X-Forwarded-For is ignored.
  // Too high a number lets anyone make up an IP address and pass the rate limits.
  TRUST_PROXY_HOPS: z.coerce.number('TRUST_PROXY_HOPS must be a whole number').int().min(0).default(0),
  // Login with a code by SMS. Off unless set to "true". In production it needs a real SMS provider, and off it needs Google login.
  PHONE_LOGIN_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  // Shows the login code in the answer and in the app. Works only with NODE_ENV=development. Production refuses it.
  DEV_OTP_IN_RESPONSE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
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
  // The messages never repeat a value: they end up in logs.
  const refuse = (name: string, message: string) => ctx.addIssue({ code: 'custom', path: [name], message });
  if (env.NODE_ENV === 'development' && !isLocalOrigin(env.WEB_ORIGIN)) {
    refuse('WEB_ORIGIN', 'In development this must be localhost or a private network address. On a host, set NODE_ENV=production');
  }
  if (env.NODE_ENV === 'production') {
    for (const name of NO_PLACEHOLDER) if (PLACEHOLDER.test(env[name] ?? '')) refuse(name, 'This is still the placeholder of .env.example. Set a real value');
    SECRETS.forEach((name, i) => {
      const same = SECRETS.slice(0, i).find((other) => env[other] === env[name]);
      if (same) refuse(name, `Must not be the same as ${same}`);
    });
    if (!env.PHONE_LOGIN_ENABLED && !env.GOOGLE_CLIENT_ID?.trim()) {
      refuse('GOOGLE_CLIENT_ID', 'Required when PHONE_LOGIN_ENABLED is not true: nobody could log in');
    }
    if (env.DEV_OTP_IN_RESPONSE) refuse('DEV_OTP_IN_RESPONSE', 'Cannot be true in production');
  }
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
