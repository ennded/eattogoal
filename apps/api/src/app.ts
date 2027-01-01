import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { pinoHttp } from 'pino-http';
import cookieParser from 'cookie-parser';
import type { Logger } from 'pino';
import { healthRouter } from './routes/health.js';
import { createAdminRouter } from './routes/admin/index.js';
import { createAccountRouter } from './routes/account/index.js';
import { createAuthRouter } from './routes/auth/index.js';
import { createProfileRouter } from './routes/profile/index.js';
import { createPantryRouter } from './routes/pantry/index.js';
import { createPlansRouter } from './routes/plans/index.js';
import { createFoodsRouter } from './routes/foods/index.js';
import { createRecipesRouter } from './routes/recipes/index.js';
import { createInstamartDisabledRouter, createInstamartRouter } from './routes/instamart/index.js';
import { PlanRunner } from './services/planner/planRunner.js';
import { AccountDeletion } from './services/account/deleteAccount.js';
import { InstamartService } from './services/instamart/service.js';
import { MockInstamartClient } from './services/instamart/mockClient.js';
import type { InstamartClient } from './services/instamart/types.js';
import { notFoundHandler } from './middleware/notFound.js';
import { createErrorHandler } from './middleware/errorHandler.js';
import { createApiLimiter } from './middleware/rateLimiter.js';
import { requireAuth } from './middleware/requireAuth.js';
import { requireAdmin } from './middleware/requireAdmin.js';
import {
  JSON_BODY_LIMIT,
  LOG_REDACT_CENSOR,
  LOG_REDACT_PATHS,
  LOG_REDACT_QUERY_KEYS,
} from './config/constants.js';
import { OtpService } from './services/otp/otpService.js';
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
  /** Missing: no Google client ID is set, so Google login is off. */
  googleVerifier?: GoogleVerifier;
  /** Not used for new answers (only a yes/no is saved now). Still needed to read answers saved before that. */
  healthEncryptionKey: string;
  /** NODE_ENV. Only used to decide if the dev-only devOtp may be returned. Missing means never. */
  nodeEnv?: 'development' | 'test' | 'production';
  /** The clock of the plan and profile routes. Only tests pass it. */
  now?: () => Date;
  /** Makes the plans. Only tests pass it. */
  planner?: PlanRunner;
  /** Instamart cart fill. Missing: off (INSTAMART_ENABLED is not true). */
  instamart?: { client: InstamartClient; tokenKey: string; redirectUri: string; now?: () => Date; checkoutEnabled?: boolean };
}

/** Hides the values of one-time secrets (OAuth code and state) in a logged URL. */
export function redactUrl(url: string): string {
  const at = url.indexOf('?');
  if (at < 0) return url;
  const params = new URLSearchParams(url.slice(at + 1));
  for (const key of LOG_REDACT_QUERY_KEYS) if (params.has(key)) params.set(key, LOG_REDACT_CENSOR);
  return `${url.slice(0, at)}?${params.toString()}`;
}

export function createApp(opts: AppOptions): Express {
  const { webOrigin, logger, isProduction, jwtSecret, jwtRefreshSecret, otpSecret, smsProvider, goalParser, googleVerifier, nodeEnv, now, instamart, planner = new PlanRunner({ logger }) } = opts;
  if (isProduction && instamart?.client instanceof MockInstamartClient) {
    throw new Error('The mock Instamart client cannot be used in production.');
  }
  const app = express();
  const instamartService = instamart && new InstamartService(instamart);
  const otp = new OtpService({ secret: otpSecret, smsProvider, nodeEnv });
  const deletion = new AccountDeletion({ instamart: instamartService, logger, now });
  // server.ts finishes deletions that were cut off.
  app.locals.accountDeletion = deletion;
  // server.ts stops it at shutdown.
  app.locals.planner = planner;

  app.use(helmet());
  app.use(cors({ origin: webOrigin, credentials: true }));
  app.use(express.json({ limit: JSON_BODY_LIMIT }));
  app.use(cookieParser());
  // Access tokens (Authorization) and refresh tokens (Cookie / Set-Cookie) must never reach the logs,
  // whatever logger is passed in.
  app.use(
    pinoHttp({
      logger: logger.child({}, { redact: { paths: LOG_REDACT_PATHS, censor: LOG_REDACT_CENSOR } }),
      // The URL is logged too: the Instamart callback carries a one-time code and state in it, and its redirect a link code.
      serializers: {
        req: (req: { url?: string; query?: Record<string, unknown> }) => {
          const query = req.query ? { ...req.query } : req.query;
          if (query) for (const key of LOG_REDACT_QUERY_KEYS) if (key in query) query[key] = LOG_REDACT_CENSOR;
          return { ...req, url: req.url ? redactUrl(req.url) : req.url, query };
        },
        // The callback's redirect carries the one-time link code.
        res: (res: { headers?: Record<string, unknown> }) => {
          const location = res.headers?.location;
          return typeof location === 'string' ? { ...res, headers: { ...res.headers, location: redactUrl(location) } } : res;
        },
      },
    }),
  );

  app.use('/api', createApiLimiter({ jwtSecret, jwtRefreshSecret }));

  app.use('/api/v1', healthRouter);
  app.use(
    '/api/v1/admin',
    requireAuth(jwtSecret),
    requireAdmin(),
    createAdminRouter({ now }),
  );
  app.use(
    '/api/v1/auth',
    createAuthRouter({ jwtSecret, jwtRefreshSecret, otp, deletion, googleVerifier, isProduction, logger }),
  );
  app.use('/api/v1/account', createAccountRouter({ jwtSecret, otp, deletion, googleVerifier }));
  app.use(
    '/api/v1/profile',
    createProfileRouter({ jwtSecret, goalParser, now }),
  );
  app.use('/api/v1/plans', createPlansRouter({ jwtSecret, planner, now }));
  app.use('/api/v1/pantry', createPantryRouter({ jwtSecret, now }));
  app.use('/api/v1/foods', createFoodsRouter({ jwtSecret }));
  app.use('/api/v1/recipes', createRecipesRouter({ jwtSecret }));
  app.use(
    '/api/v1/instamart',
    instamartService ? createInstamartRouter({ jwtSecret, service: instamartService }) : createInstamartDisabledRouter(),
  );

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger, isProduction));

  return app;
}
