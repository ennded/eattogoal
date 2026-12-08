import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pino from 'pino';
import { loadEnv } from './config/env.js';
import { createApp } from './app.js';
import { connectWithRetry, disconnect } from './db/connect.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
dotenv.config({ path: path.join(repoRoot, '.env') });

const env = loadEnv();

const logger = pino({ level: env.LOG_LEVEL });

const app = createApp({
  webOrigin: env.WEB_ORIGIN,
  logger,
  isProduction: env.NODE_ENV === 'production',
  adminApiKey: env.ADMIN_API_KEY,
});

connectWithRetry(env.MONGODB_URI, logger);

const server = app.listen(env.PORT, () => {
  logger.info(`API listening on port ${env.PORT}`);
});

async function shutdown(signal: string): Promise<void> {
  logger.info(`Received ${signal}, shutting down`);

  server.close(async () => {
    await disconnect();
    logger.info('Shutdown complete');
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
