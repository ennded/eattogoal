import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { isAccountBlocked } from '../services/account/blocked.js';
import { ApiError } from './errorHandler.js';
import { verifyAccessToken } from '../routes/auth/jwtUtils.js';

export interface AuthPayload {
  sub: string;
  role: 'user' | 'admin';
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthPayload;
    }
  }
}

export function requireAuth(jwtSecret: string): RequestHandler {
  return async function requireAuthMiddleware(req: Request, _res: Response, next: NextFunction): Promise<void> {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      next(new ApiError(401, 'UNAUTHORIZED', 'Bearer token required'));
      return;
    }
    try {
      req.user = verifyAccessToken(header.slice(7), jwtSecret);
    } catch {
      next(new ApiError(401, 'UNAUTHORIZED', 'Invalid or expired token'));
      return;
    }
    try {
      // A login token works for 15 minutes. Without this, it could bring back data of a deleted account.
      if (await isAccountBlocked(req.user.sub)) {
        next(new ApiError(401, 'UNAUTHORIZED', 'This account was deleted'));
        return;
      }
    } catch (err) {
      next(err);
      return;
    }
    next();
  };
}
