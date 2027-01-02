import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { pinoHttp } from 'pino-http';
import cookieParser from 'cookie-parser';
import type { Logger } from 'pino';
import { healthRouter } from './routes/health.js';
import { createConfigRouter } from './routes/config.js';
import { createAdminRouter } from './routes/admin/index.js';
import { createAccountRouter } from './routes/account/index.js';
import { createAuthRouter } from './routes/auth/index.js';
import { createProfileRouter } from './routes/profile/index.js';
import { createPantryRouter } from './routes/pantry/index.js';
import { createPlansRouter } from './routes/plans/index.js';
import { createOwnDishesRouter } from './routes/ownDishes/index.js';
import { createFoodsRouter } from './routes/foods/index.js';
import { createRecipesRouter } from './routes/recipes/index.js';
import { createInstamartDisabledRouter, createInstamartRouter } from './routes/instamart/index.js';
import { KEY_VERSION, setHealthKeys } from './services/healthVault.js';
import { PlanRunner } from './services/planner/planRunner.js';
import { AccountDeletion } from './services/account/deleteAccount.js';
import { InstamartService } from './services/instamart/service.js';
import { MockInstamartClient } from './services/instamart/mockClient.js';
import type { InstamartClient } from './services/instamart/types.js';
import { notFoundHandler } from './middleware/notFound.js';
import { createErrorHandler } from './middleware/errorHandler.js';
import { createApiLimiter } from './middleware/rateLimiter.js';
import { safeError } from './middleware/safeError.js';
import { requireAuth } from './middleware/requireAuth.js';
import { requireAdmin } from './middleware/requireAdmin.js';
import {
  JSON_BODY_LIMIT,
  LOG_REDACT_CENSOR,
  LOG_REDACT_PATHS,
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
  /** Missing: phone login is off (PHONE_LOGIN_ENABLED is not true). */
  smsProvider?: SmsProvider;
  /** Missing: a typed goal is off. */
  goalParser?: GoalParser;
  /** Missing: no Google client ID is set, so Google login is off. */
  googleVerifier?: GoogleVerifier;
  /** Encrypts the body and health answers (services/healthVault.ts). */
  healthEncryptionKey: string;
  /** NODE_ENV. Only used to decide if the dev-only devOtp may be returned. Missing means never. */
  nodeEnv?: 'development' | 'test' | 'production';
  /** DEV_OTP_IN_RESPONSE. The dev-only devOtp needs this and nodeEnv 'development'. Missing means never. */
  devOtpInResponse?: boolean;
  /** How many proxies stand in front of the API. Missing means none: X-Forwarded-For is ignored. */
  trustProxyHops?: number;
  /** The clock of the plan and profile routes. Only tests pass it. */
  now?: () => Date;
  /** Makes the plans. Only tests pass it. */
  planner?: PlanRunner;
  /** Instamart cart fill. Missing: off (INSTAMART_ENABLED is not true). */
  instamart?: { client: InstamartClient; tokenKey: string; redirectUri: string; now?: () => Date; checkoutEnabled?: boolean };
}

/**
 * A URL for the log, without its query text. That can hold one-time secrets (OAuth code and state), or tell what a user is
 * allergic to or avoids (food search).
 */
function redactUrl(url: string): string {
  const at = url.search(/[?#]/);
  return at < 0 ? url : `${url.slice(0, at)}?${LOG_REDACT_CENSOR}`;
}

/** The same headers, without the query text of the URLs in them. */
function redactHeaders(headers: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!headers) return headers;
  const safe = { ...headers };
  for (const name of ['referer', 'location']) if (typeof safe[name] === 'string') safe[name] = redactUrl(safe[name]);
  return safe;
}

export function createApp(opts: AppOptions): Express {
  const { webOrigin, logger, isProduction, jwtSecret, jwtRefreshSecret, otpSecret, smsProvider, goalParser, googleVerifier, healthEncryptionKey, nodeEnv, devOtpInResponse, trustProxyHops = 0, now, instamart, planner = new PlanRunner({ logger }) } = opts;
  if (isProduction && instamart?.client instanceof MockInstamartClient) {
    throw new Error('The mock Instamart client cannot be used in production.');
  }
  setHealthKeys({ [KEY_VERSION]: healthEncryptionKey });
  const app = express();
  // A number, never true: true would believe any address a client writes in X-Forwarded-For.
  app.set('trust proxy', trustProxyHops);
  const instamartService = instamart && new InstamartService(instamart);
  const otp = smsProvider && new OtpService({ secret: otpSecret, smsProvider, nodeEnv, devOtpInResponse });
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
      serializers: {
        req: (req: { url?: string; headers?: Record<string, unknown> }) => ({
          ...req, url: req.url && redactUrl(req.url), query: undefined, headers: redactHeaders(req.headers),
        }),
        // The redirect of the Instamart callback carries a one-time link code.
        res: (res: { headers?: Record<string, unknown> }) => ({ ...res, headers: redactHeaders(res.headers) }),
        // pino-http logs an error itself when a response breaks off. `raw` is the real error: the stack next to it has the causes in it.
        err: (err: { raw?: unknown }) => safeError(err.raw ?? err),
      },
    }),
  );

  app.use('/api', createApiLimiter({ jwtSecret, jwtRefreshSecret }));

  app.use('/api/v1', healthRouter);
  app.use('/api/v1', createConfigRouter({ phone: Boolean(otp), google: Boolean(googleVerifier) }));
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
  app.use('/api/v1/own-dishes', createOwnDishesRouter({ jwtSecret }));
  app.use('/api/v1/recipes', createRecipesRouter({ jwtSecret }));
  app.use(
    '/api/v1/instamart',
    instamartService ? createInstamartRouter({ jwtSecret, service: instamartService }) : createInstamartDisabledRouter(),
  );

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}
