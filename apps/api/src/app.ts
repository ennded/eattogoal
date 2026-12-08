import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { pinoHttp } from 'pino-http';
import type { Logger } from 'pino';
import { healthRouter } from './routes/health.js';
import { adminRouter } from './routes/admin/index.js';
import { notFoundHandler } from './middleware/notFound.js';
import { createErrorHandler } from './middleware/errorHandler.js';
import { requireAdmin } from './middleware/requireAdmin.js';
import {
  JSON_BODY_LIMIT,
  RATE_LIMIT_MAX_REQUESTS,
  RATE_LIMIT_WINDOW_MS,
} from './config/constants.js';

export interface AppOptions {
  webOrigin: string;
  logger: Logger;
  isProduction: boolean;
  adminApiKey: string;
}

export function createApp({ webOrigin, logger, isProduction, adminApiKey }: AppOptions): Express {
  const app = express();

  app.use(helmet());
  app.use(cors({ origin: webOrigin }));
  app.use(express.json({ limit: JSON_BODY_LIMIT }));
  app.use(pinoHttp({ logger }));

  const apiLimiter = rateLimit({
    windowMs: RATE_LIMIT_WINDOW_MS,
    max: RATE_LIMIT_MAX_REQUESTS,
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use('/api', apiLimiter);

  app.use('/api/v1', healthRouter);
  app.use('/api/v1/admin', requireAdmin(adminApiKey), adminRouter);

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger, isProduction));

  return app;
}
