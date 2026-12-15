import { Router, type Response } from 'express';
import type { Request } from 'express';
import { otpSendRequestSchema, otpVerifyRequestSchema, googleAuthRequestSchema } from '@eat2goal/shared';
import { OtpModel } from '../../models/Otp.js';
import { UserModel } from '../../models/User.js';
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
} from './jwtUtils.js';
import {
  OTP_TTL_MS,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_COOLDOWN_MS,
  generateOtp,
  hashOtp,
} from './otpUtils.js';

export interface AuthRouterOptions {
  jwtSecret: string;
  jwtRefreshSecret: string;
  otpSecret: string;
  smsProvider: SmsProvider;
  googleVerifier: GoogleVerifier;
  isProduction: boolean;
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
  const { jwtSecret, jwtRefreshSecret, otpSecret, smsProvider, googleVerifier, isProduction } = opts;

  // POST /auth/otp/send
  router.post('/otp/send', async (req: Request, res: Response, next) => {
    try {
      const { phone } = parseBody(otpSendRequestSchema, req.body);

      const existing = await OtpModel.findOne({ phone });
      if (existing) {
        const ageMs = Date.now() - existing.createdAt.getTime();
        if (ageMs < OTP_RESEND_COOLDOWN_MS) {
          throw new ApiError(429, 'TOO_MANY_REQUESTS', 'Please wait 60 seconds before requesting another OTP');
        }
        await OtpModel.deleteOne({ phone });
      }

      const otp = generateOtp();
      const codeHash = hashOtp(otp, otpSecret);
      const expiresAt = new Date(Date.now() + OTP_TTL_MS);

      await OtpModel.create({ phone, codeHash, attempts: 0, expiresAt, createdAt: new Date() });
      await smsProvider.send(phone, `Your Eat2Goal OTP is ${otp}. Valid for 5 minutes.`);

      res.json({ message: 'OTP sent' });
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

      let user = await UserModel.findOne({ phone });
      if (!user) {
        user = await UserModel.create({ phone, role: 'user', tokenVersion: 0 });
      }

      const accessToken = signAccessToken(user._id.toString(), user.role, jwtSecret);
      const refreshToken = signRefreshToken(user._id.toString(), user.tokenVersion, jwtRefreshSecret);

      res.cookie(REFRESH_COOKIE_NAME, refreshToken, cookieOptions(isProduction));
      res.json({ accessToken, user: toUserDto(user) });
    } catch (err) {
      next(err);
    }
  });

  // POST /auth/google
  router.post('/google', async (req: Request, res: Response, next) => {
    try {
      const { idToken } = parseBody(googleAuthRequestSchema, req.body);
      const payload = await googleVerifier.verify(idToken);

      let user = await UserModel.findOne({ googleId: payload.sub });
      if (!user) {
        user = await UserModel.create({ googleId: payload.sub, role: 'user', tokenVersion: 0 });
      }

      const accessToken = signAccessToken(user._id.toString(), user.role, jwtSecret);
      const refreshToken = signRefreshToken(user._id.toString(), user.tokenVersion, jwtRefreshSecret);

      res.cookie(REFRESH_COOKIE_NAME, refreshToken, cookieOptions(isProduction));
      res.json({ accessToken, user: toUserDto(user) });
    } catch (err) {
      next(err);
    }
  });

  // POST /auth/refresh
  router.post('/refresh', async (req: Request, res: Response, next) => {
    try {
      const token: string | undefined = req.cookies?.[REFRESH_COOKIE_NAME];
      if (!token) {
        throw new ApiError(401, 'UNAUTHORIZED', 'No refresh token');
      }

      let payload: { sub: string; ver: number };
      try {
        payload = verifyRefreshToken(token, jwtRefreshSecret);
      } catch {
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
  router.post('/logout', requireAuth(jwtSecret), async (req: Request, res: Response, next) => {
    try {
      await UserModel.updateOne({ _id: req.user!.sub }, { $inc: { tokenVersion: 1 } });
      res.clearCookie(REFRESH_COOKIE_NAME, { ...cookieOptions(isProduction), maxAge: 0 });
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
