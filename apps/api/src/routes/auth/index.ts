import { Router, type Response } from 'express';
import type { Request } from 'express';
import type { Logger } from 'pino';
import { otpSendRequestSchema, otpVerifyRequestSchema, googleAuthRequestSchema } from '@eat2goal/shared';
import { OtpModel, OtpSendModel } from '../../models/Otp.js';
import { UserModel } from '../../models/User.js';
import { RefreshSessionModel } from '../../models/RefreshSession.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import type { SmsProvider } from '../../services/sms/SmsProvider.js';
import type { GoogleVerifier } from '../../services/google/GoogleVerifier.js';
import { parseBody } from '../admin/validateBody.js';
import {
  REFRESH_COOKIE_NAME,
  REFRESH_COOKIE_MAX_AGE_MS,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  type RefreshPayload,
} from './jwtUtils.js';
import {
  OTP_TTL_MS,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_COOLDOWN_MS,
  generateOtp,
  hashOtp,
} from './otpUtils.js';
import { isMobileClient, issueMobileRefreshToken, mobileRefreshBodySchema } from './mobileSession.js';

export interface AuthRouterOptions {
  jwtSecret: string;
  jwtRefreshSecret: string;
  otpSecret: string;
  smsProvider: SmsProvider;
  googleVerifier: GoogleVerifier;
  isProduction: boolean;
  logger?: Logger;
  nodeEnv?: 'development' | 'test' | 'production';
}

function cookieOptions(isProduction: boolean) {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'strict' as const,
    path: '/api/v1/auth',
    maxAge: REFRESH_COOKIE_MAX_AGE_MS,
  };
}

function toUserDto(user: { _id: { toString(): string }; phone?: string; googleId?: string; role: string; createdAt: Date }) {
  return {
    id: user._id.toString(),
    phone: user.phone,
    googleId: user.googleId,
    role: user.role as 'user' | 'admin',
    createdAt: user.createdAt.toISOString(),
  };
}

/**
 * Takes the one send allowed per phone in 60 seconds. Returns 0 when it was free, or how long to wait (ms).
 * One database step, so two requests at once cannot both send. It does not depend on the code itself, which is
 * deleted after too many wrong tries.
 */
async function reserveOtpSend(phone: string): Promise<number> {
  const now = Date.now();
  const nextAllowedAt = new Date(now + OTP_RESEND_COOLDOWN_MS);
  try {
    await OtpSendModel.updateOne(
      { _id: phone, nextAllowedAt: { $lte: new Date(now) } },
      { $set: { nextAllowedAt } },
      { upsert: true },
    );
    return 0;
  } catch (err) {
    // Duplicate _id: a row for this phone exists and its time is not over.
    if ((err as { code?: number }).code !== 11000) throw err;
    const row = await OtpSendModel.findById(phone).lean();
    return Math.max(1, (row?.nextAllowedAt.getTime() ?? now) - now);
  }
}

async function releaseOtpSend(phone: string): Promise<void> {
  await OtpSendModel.deleteOne({ _id: phone });
}

export function createAuthRouter(opts: AuthRouterOptions): Router {
  const router = Router();
  const { jwtSecret, jwtRefreshSecret, otpSecret, smsProvider, googleVerifier, isProduction, logger, nodeEnv } = opts;

  type SessionUser = Parameters<typeof toUserDto>[0] & { role: string; tokenVersion: number };

  /**
   * Sends the login result.
   * - Web: refresh token goes into the httpOnly cookie only (never in the body).
   * - Mobile (X-Client: mobile): refresh token goes into the JSON body only, backed by a session row.
   */
  async function sendSession(req: Request, res: Response, user: SessionUser): Promise<void> {
    const userId = user._id.toString();
    const role = user.role as 'user' | 'admin';
    const accessToken = signAccessToken(userId, role, jwtSecret);

    if (isMobileClient(req)) {
      const refreshToken = await issueMobileRefreshToken(userId, user.tokenVersion, jwtRefreshSecret);
      res.json({ accessToken, refreshToken, user: toUserDto(user) });
      return;
    }

    const refreshToken = signRefreshToken(userId, user.tokenVersion, jwtRefreshSecret);
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, cookieOptions(isProduction));
    res.json({ accessToken, user: toUserDto(user) });
  }

  function verifyRefreshOrThrow(token: string): RefreshPayload {
    try {
      return verifyRefreshToken(token, jwtRefreshSecret);
    } catch {
      throw new ApiError(401, 'UNAUTHORIZED', 'Invalid or expired refresh token');
    }
  }

  // POST /auth/otp/send
  router.post('/otp/send', async (req: Request, res: Response, next) => {
    try {
      const { phone } = parseBody(otpSendRequestSchema, req.body);

      const waitMs = await reserveOtpSend(phone);
      if (waitMs > 0) {
        const retryAfterSeconds = Math.ceil(waitMs / 1000);
        throw new ApiError(
          429,
          'TOO_MANY_REQUESTS',
          `Please wait ${retryAfterSeconds} seconds before asking for a new code`,
          { retryAfterSeconds },
        );
      }
      await OtpModel.deleteMany({ phone });

      const otp = generateOtp();
      const codeHash = hashOtp(otp, otpSecret);
      const expiresAt = new Date(Date.now() + OTP_TTL_MS);

      try {
        await OtpModel.create({ phone, codeHash, attempts: 0, expiresAt, createdAt: new Date() });
        await smsProvider.send(phone, `Your Eat2Goal OTP is ${otp}. Valid for 5 minutes.`);
      } catch (err) {
        // Nothing reached the user, so they may try again at once.
        await releaseOtpSend(phone);
        throw err;
      }

      // DEV ONLY: a provider that only prints the code (no real SMS) may also hand it back,
      // and only when NODE_ENV is "development". Any other case: the code is never in the response.
      const revealOtp = nodeEnv === 'development' && smsProvider.exposesOtpInDev === true;
      const sent = { message: 'OTP sent', resendInSeconds: OTP_RESEND_COOLDOWN_MS / 1000 };
      res.json(revealOtp ? { ...sent, devOtp: otp } : sent);
    } catch (err) {
      next(err);
    }
  });

  // POST /auth/otp/verify
  router.post('/otp/verify', async (req: Request, res: Response, next) => {
    try {
      const { phone, code } = parseBody(otpVerifyRequestSchema, req.body);

      const otpDoc = await OtpModel.findOne({ phone });
      if (!otpDoc || otpDoc.expiresAt < new Date()) {
        await OtpModel.deleteOne({ phone });
        throw new ApiError(400, 'OTP_EXPIRED', 'OTP not found or expired. Please request a new one.');
      }

      if (otpDoc.attempts >= OTP_MAX_ATTEMPTS) {
        await OtpModel.deleteOne({ phone });
        throw new ApiError(400, 'OTP_MAX_ATTEMPTS', 'Too many wrong attempts. Please request a new OTP.');
      }

      const submitted = hashOtp(code, otpSecret);
      if (submitted !== otpDoc.codeHash) {
        otpDoc.attempts += 1;
        await otpDoc.save();
        const remaining = OTP_MAX_ATTEMPTS - otpDoc.attempts;
        throw new ApiError(400, 'OTP_WRONG', `Wrong OTP. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`);
      }

      await OtpModel.deleteOne({ phone });
      // The right code was typed, so the next login (for example after Log out) need not wait.
      await releaseOtpSend(phone);

      let user = await UserModel.findOne({ phone });
      if (!user) {
        user = await UserModel.create({ phone, role: 'user', tokenVersion: 0 });
      }

      await sendSession(req, res, user);
    } catch (err) {
      next(err);
    }
  });

  // POST /auth/google
  router.post('/google', async (req: Request, res: Response, next) => {
    try {
      const { idToken } = parseBody(googleAuthRequestSchema, req.body);

      let payload;
      try {
        payload = await googleVerifier.verify(idToken);
      } catch {
        // Wrong audience, expired, bad signature... Never echo the token or the library error.
        throw new ApiError(401, 'INVALID_GOOGLE_TOKEN', 'Google sign-in could not be verified');
      }

      let user = await UserModel.findOne({ googleId: payload.sub });
      if (!user) {
        user = await UserModel.create({ googleId: payload.sub, role: 'user', tokenVersion: 0 });
      }

      await sendSession(req, res, user);
    } catch (err) {
      next(err);
    }
  });

  // POST /auth/refresh
  // Web: refresh token comes from the cookie (stateless).
  // Mobile (X-Client: mobile): refresh token comes from the JSON body (single-use, session-backed).
  // Mobile clients must call this ONE AT A TIME: see issueMobileRefreshToken().
  router.post('/refresh', async (req: Request, res: Response, next) => {
    try {
      if (isMobileClient(req)) {
        const { refreshToken } = parseBody(mobileRefreshBodySchema, req.body);
        const payload = verifyRefreshOrThrow(refreshToken);
        if (!payload.jti) {
          throw new ApiError(401, 'UNAUTHORIZED', 'Invalid or expired refresh token');
        }

        const user = await UserModel.findById(payload.sub);
        if (!user || user.tokenVersion !== payload.ver) {
          throw new ApiError(401, 'UNAUTHORIZED', 'Session revoked');
        }

        // Spend the token. If its session row is gone, it was already used or revoked: reuse.
        const spent = await RefreshSessionModel.findOneAndDelete({ jti: payload.jti, userId: user._id });
        if (!spent) {
          await RefreshSessionModel.deleteMany({ userId: user._id });
          logger?.warn(
            { userId: user._id.toString() },
            'Mobile refresh token reuse detected; all mobile sessions of this user were revoked',
          );
          throw new ApiError(401, 'UNAUTHORIZED', 'Refresh token was already used. Please log in again.');
        }

        const accessToken = signAccessToken(user._id.toString(), user.role, jwtSecret);
        const newRefreshToken = await issueMobileRefreshToken(user._id.toString(), user.tokenVersion, jwtRefreshSecret);
        res.json({ accessToken, refreshToken: newRefreshToken, user: toUserDto(user) });
        return;
      }

      const token: string | undefined = req.cookies?.[REFRESH_COOKIE_NAME];
      if (!token) {
        throw new ApiError(401, 'UNAUTHORIZED', 'No refresh token');
      }

      const payload = verifyRefreshOrThrow(token);
      // Mobile tokens (with a session id) must not work on the stateless web path:
      // that would skip the single-use check.
      if (payload.jti) {
        throw new ApiError(401, 'UNAUTHORIZED', 'Invalid or expired refresh token');
      }

      const user = await UserModel.findById(payload.sub);
      if (!user || user.tokenVersion !== payload.ver) {
        throw new ApiError(401, 'UNAUTHORIZED', 'Session revoked');
      }

      const accessToken = signAccessToken(user._id.toString(), user.role, jwtSecret);
      const newRefreshToken = signRefreshToken(user._id.toString(), user.tokenVersion, jwtRefreshSecret);

      res.cookie(REFRESH_COOKIE_NAME, newRefreshToken, cookieOptions(isProduction));
      res.json({ accessToken, user: toUserDto(user) });
    } catch (err) {
      next(err);
    }
  });

  // POST /auth/logout  (requires auth)
  // Web: bumps tokenVersion (signs out every web session).
  // Mobile: revokes only the session of the refresh token in the body (other devices stay signed in).
  router.post('/logout', requireAuth(jwtSecret), async (req: Request, res: Response, next) => {
    try {
      if (isMobileClient(req)) {
        const { refreshToken } = parseBody(mobileRefreshBodySchema, req.body);
        const payload = verifyRefreshOrThrow(refreshToken);
        if (!payload.jti || payload.sub !== req.user!.sub) {
          throw new ApiError(401, 'UNAUTHORIZED', 'Invalid or expired refresh token');
        }
        await RefreshSessionModel.deleteOne({ jti: payload.jti, userId: payload.sub });
        res.status(204).send();
        return;
      }

      await UserModel.updateOne({ _id: req.user!.sub }, { $inc: { tokenVersion: 1 } });
      res.clearCookie(REFRESH_COOKIE_NAME, { ...cookieOptions(isProduction), maxAge: 0 });
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
