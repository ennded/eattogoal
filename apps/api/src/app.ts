import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { pinoHttp } from 'pino-http';
import cookieParser from 'cookie-parser';
import type { Logger } from 'pino';
import { healthRouter } from './routes/health.js';
import { adminRouter } from './routes/admin/index.js';
import { createAuthRouter } from './routes/auth/index.js';
import { createProfileRouter } from './routes/profile/index.js';
import { createPantryRouter } from './routes/pantry/index.js';
import { createPlansRouter } from './routes/plans/index.js';
import { createRecipesRouter } from './routes/recipes/index.js';
import { notFoundHandler } from './middleware/notFound.js';
import { createErrorHandler } from './middleware/errorHandler.js';
import { requireAuth } from './middleware/requireAuth.js';
import { requireAdmin } from './middleware/requireAdmin.js';
import {
  JSON_BODY_LIMIT,
  LOG_REDACT_CENSOR,
  LOG_REDACT_PATHS,
  RATE_LIMIT_MAX_REQUESTS,
  RATE_LIMIT_WINDOW_MS,
} from './config/constants.js';
import type { SmsProvider } from './services/sms/SmsProvider.js';
import type { GoalParser } from './services/goal/GoalParser.js';
import type { GoogleVerifier } from './services/google/GoogleVerifier.js';

export interface AppOptions {
  webOrigin: string;
  logger: Logger;
  isProduction: boolean;
  jwtSecret: string;
  jwtRefreshSecret: string;
  otpSecret: string;
  smsProvider: SmsProvider;
  goalParser: GoalParser;
  googleVerifier: GoogleVerifier;
  healthEncryptionKey: string;
  /** NODE_ENV. Only used to decide if the dev-only devOtp may be returned. Missing means never. */
  nodeEnv?: 'development' | 'test' | 'production';
  /** The clock of the plan routes. Only tests pass it. */
  now?: () => Date;
}

export function createApp(opts: AppOptions): Express {
  const { webOrigin, logger, isProduction, jwtSecret, jwtRefreshSecret, otpSecret, smsProvider, goalParser, googleVerifier, healthEncryptionKey, nodeEnv, now } = opts;
  const app = express();

  app.use(helmet());
  app.use(cors({ origin: webOrigin, credentials: true }));
  app.use(express.json({ limit: JSON_BODY_LIMIT }));
  app.use(cookieParser());
  // Access tokens (Authorization) and refresh tokens (Cookie / Set-Cookie) must never reach the logs,
  // whatever logger is passed in.
  app.use(
    pinoHttp({
      logger: logger.child({}, { redact: { paths: LOG_REDACT_PATHS, censor: LOG_REDACT_CENSOR } }),
    }),
  );

  const apiLimiter = rateLimit({
    windowMs: RATE_LIMIT_WINDOW_MS,
    max: RATE_LIMIT_MAX_REQUESTS,
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use('/api', apiLimiter);

  app.use('/api/v1', healthRouter);
  app.use(
    '/api/v1/admin',
    requireAuth(jwtSecret),
    requireAdmin(),
    adminRouter,
  );
  app.use(
    '/api/v1/auth',
    createAuthRouter({ jwtSecret, jwtRefreshSecret, otpSecret, smsProvider, googleVerifier, isProduction, logger, nodeEnv }),
  );
  app.use(
    '/api/v1/profile',
    createProfileRouter({ jwtSecret, goalParser, healthEncryptionKey }),
  );
  app.use('/api/v1/plans', createPlansRouter({ jwtSecret, now }));
  app.use('/api/v1/pantry', createPantryRouter({ jwtSecret }));
  app.use('/api/v1/recipes', createRecipesRouter({ jwtSecret }));

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger, isProduction));

  return app;
}
