import { Router, type Response } from 'express';
import type { Request } from 'express';
import type { Logger } from 'pino';
import { otpSendRequestSchema, otpVerifyRequestSchema, googleAuthRequestSchema } from '@eat2goal/shared';
import { UserModel } from '../../models/User.js';
import { RefreshSessionModel } from '../../models/RefreshSession.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { isAccountBlocked, type AccountDeletion } from '../../services/account/deleteAccount.js';
import { otpOrRefuse, type OtpService } from '../../services/otp/otpService.js';
import { isDeletionNonce } from '../../services/account/googleChallenge.js';
import { verifyGoogleToken } from '../../services/google/googleLogin.js';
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
import { isMobileClient, issueMobileRefreshToken, mobileRefreshBodySchema } from './mobileSession.js';

export interface AuthRouterOptions {
  jwtSecret: string;
  jwtRefreshSecret: string;
  /** Missing: phone login is off. */
  otp?: OtpService;
  deletion: AccountDeletion;
  /** Missing: Google login is off. */
  googleVerifier?: GoogleVerifier;
  isProduction: boolean;
  logger?: Logger;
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

export function createAuthRouter(opts: AuthRouterOptions): Router {
  const router = Router();
  const { jwtSecret, jwtRefreshSecret, otp, deletion, googleVerifier, isProduction, logger } = opts;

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
      const service = otpOrRefuse(otp);
      const { phone } = parseBody(otpSendRequestSchema, req.body);

      res.json(await service.send(phone, 'login', (code) => `Your Eat2Goal OTP is ${code}. Valid for 5 minutes.`));
    } catch (err) {
      next(err);
    }
  });

  // POST /auth/otp/verify
  router.post('/otp/verify', async (req: Request, res: Response, next) => {
    try {
      const service = otpOrRefuse(otp);
      const { phone, code } = parseBody(otpVerifyRequestSchema, req.body);

      await service.verify(phone, 'login', code);

      let user = await UserModel.findOne({ phone });
      // An account that is being deleted: finish that first. Then this is a new account.
      if (user && (await deletion.finishIfBlocked(user._id.toString()))) user = null;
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
      const { sub: googleId, nonce } = await verifyGoogleToken(googleVerifier, idToken, 401);
      if (isDeletionNonce(nonce)) {
        throw new ApiError(401, 'INVALID_GOOGLE_TOKEN', 'Google sign-in could not be verified. Please try again.');
      }

      // By Google's account ID only. An email address can change, and is never used to find or join accounts.
      let user = await UserModel.findOne({ googleId });
      if (user && (await deletion.finishIfBlocked(user._id.toString()))) user = null;
      if (!user) {
        user = await UserModel.create({ googleId, role: 'user', tokenVersion: 0 }).catch(async (err: unknown) => {
          // Two first logins at once: the other one made the account.
          const other = (err as { code?: number }).code === 11000 ? await UserModel.findOne({ googleId }) : null;
          if (!other) throw err;
          return other;
        });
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
        if (!user || user.tokenVersion !== payload.ver || (await isAccountBlocked(payload.sub))) {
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
      if (!user || user.tokenVersion !== payload.ver || (await isAccountBlocked(payload.sub))) {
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
