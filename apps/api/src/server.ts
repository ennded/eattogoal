import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pino from 'pino';
import { loadEnv } from './config/env.js';
import { createApp } from './app.js';
import mongoose from 'mongoose';
import { connectWithRetry, disconnect } from './db/connect.js';
import { keepDeletionsGoing, type AccountDeletion } from './services/account/deleteAccount.js';
import type { PlanRunner } from './services/planner/planRunner.js';
import { ConsoleSmsProvider } from './services/sms/SmsProvider.js';
import { MockGoalParser } from './services/goal/GoalParser.js';
import { RealGoogleVerifier } from './services/google/GoogleVerifier.js';
import { MockInstamartClient } from './services/instamart/mockClient.js';
import { SwiggyInstamartClient } from './services/instamart/swiggyClient.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
dotenv.config({ path: path.join(repoRoot, '.env') });

const env = loadEnv();

const smsProvider = new ConsoleSmsProvider();
const goalParser = new MockGoalParser();
// Accept Google tokens for the web client ID and/or the Android client ID.
const googleAudiences = [env.GOOGLE_CLIENT_ID, env.GOOGLE_ANDROID_CLIENT_ID].filter(
  (id): id is string => Boolean(id),
);
// Without a client ID Google login is off. Never a mock here: it would accept any text as a Google login.
const googleVerifier = googleAudiences.length > 0 ? new RealGoogleVerifier(googleAudiences) : undefined;

if (env.NODE_ENV === 'production') {
  if (smsProvider instanceof ConsoleSmsProvider) {
    throw new Error('ConsoleSmsProvider cannot be used in production. Set a real SMS provider.');
  }
  if (goalParser instanceof MockGoalParser) {
    throw new Error('MockGoalParser cannot be used in production. Set a real GoalParser.');
  }
}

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
if (!googleVerifier) logger.warn('GOOGLE_CLIENT_ID is not set: Google login is off. Phone login works.');

const app = createApp({
  webOrigin: env.WEB_ORIGIN,
  logger,
  isProduction: env.NODE_ENV === 'production',
  jwtSecret: env.JWT_SECRET,
  jwtRefreshSecret: env.JWT_REFRESH_SECRET,
  otpSecret: env.OTP_SECRET,
  smsProvider,
  goalParser,
  googleVerifier,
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
