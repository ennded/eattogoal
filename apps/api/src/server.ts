import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pino from 'pino';
import { loadEnv } from './config/env.js';
import { createProviders } from './config/providers.js';
import { createApp } from './app.js';
import mongoose from 'mongoose';
import { connectWithRetry, disconnect } from './db/connect.js';
import { keepDeletionsGoing, type AccountDeletion } from './services/account/deleteAccount.js';
import { keyFingerprint } from './services/healthVault.js';
import type { PlanRunner } from './services/planner/planRunner.js';
import { MockInstamartClient } from './services/instamart/mockClient.js';
import { SwiggyInstamartClient } from './services/instamart/swiggyClient.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
dotenv.config({ path: path.join(repoRoot, '.env') });

const env = loadEnv();

const providers = createProviders(env);

// Instamart is off unless INSTAMART_ENABLED=true. loadEnv() already refuses the mock client in production.
const instamart =
  env.INSTAMART_ENABLED && env.INSTAMART_TOKEN_KEY && env.SWIGGY_REDIRECT_URI
    ? {
        client: env.INSTAMART_CLIENT === 'swiggy' ? new SwiggyInstamartClient(env.SWIGGY_BASE_URL, env.INSTAMART_CHECKOUT_ENABLED) : new MockInstamartClient(),
        tokenKey: env.INSTAMART_TOKEN_KEY,
        redirectUri: env.SWIGGY_REDIRECT_URI,
        checkoutEnabled: env.INSTAMART_CHECKOUT_ENABLED,
      }
    : undefined;

const logger = pino({ level: env.LOG_LEVEL });
if (!providers.googleVerifier) logger.warn('GOOGLE_CLIENT_ID is not set: Google login is off.');
if (!providers.smsProvider) logger.warn('PHONE_LOGIN_ENABLED is not true: phone login is off.');

// The same short hash as encrypt-profiles shows: both must use the same key.
logger.info(`Health key fingerprint: ${keyFingerprint(env.HEALTH_ENCRYPTION_KEY)}`);

const app = createApp({
  webOrigin: env.WEB_ORIGIN,
  logger,
  isProduction: env.NODE_ENV === 'production',
  jwtSecret: env.JWT_SECRET,
  jwtRefreshSecret: env.JWT_REFRESH_SECRET,
  otpSecret: env.OTP_SECRET,
  ...providers,
  healthEncryptionKey: env.HEALTH_ENCRYPTION_KEY,
  nodeEnv: env.NODE_ENV,
  devOtpInResponse: env.DEV_OTP_IN_RESPONSE,
  trustProxyHops: env.TRUST_PROXY_HOPS,
  instamart,
});

keepDeletionsGoing(app.locals.accountDeletion as AccountDeletion, mongoose.connection);
connectWithRetry(env.MONGODB_URI, logger);

const server = app.listen(env.PORT, () => {
  logger.info(`API listening on port ${env.PORT}`);
});

async function shutdown(signal: string): Promise<void> {
  logger.info(`Received ${signal}, shutting down`);
  // First, so that nobody waits for a plan that is not ready.
  await (app.locals.planner as PlanRunner).close();

  server.close(async () => {
    await disconnect();
    logger.info('Shutdown complete');
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
