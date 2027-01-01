import mongoose from 'mongoose';
import type { Logger } from 'pino';
import { DB_CONNECT_RETRY_DELAY_MS } from '../config/constants.js';
import { safeError } from '../middleware/safeError.js';

export type DbStatus = 'connected' | 'disconnected';

export function getDbStatus(): DbStatus {
  return mongoose.connection.readyState === 1 ? 'connected' : 'disconnected';
}

/**
 * Connects to MongoDB and keeps retrying in the background on failure.
 * Never throws, so the API can start even when the database is down.
 */
export function connectWithRetry(uri: string, logger: Logger): void {
  mongoose.connection.on('disconnected', () => {
    logger.warn('MongoDB disconnected');
  });

  mongoose.connection.on('error', (error) => {
    logger.error({ err: safeError(error) }, 'MongoDB connection error');
  });

  const attempt = (): void => {
    mongoose.connect(uri).then(
      () => {
        logger.info('MongoDB connected');
      },
      (error: unknown) => {
        logger.error(
          { err: safeError(error) },
          `MongoDB connection failed, retrying in ${DB_CONNECT_RETRY_DELAY_MS}ms`,
        );
        setTimeout(attempt, DB_CONNECT_RETRY_DELAY_MS);
      },
    );
  };

  attempt();
}

export async function disconnect(): Promise<void> {
  await mongoose.disconnect();
}
