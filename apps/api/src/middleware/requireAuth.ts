import type { NextFunction, Request, RequestHandler, Response } from 'express';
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
  return function requireAuthMiddleware(req: Request, _res: Response, next: NextFunction): void {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      next(new ApiError(401, 'UNAUTHORIZED', 'Bearer token required'));
      return;
    }
    try {
      req.user = verifyAccessToken(header.slice(7), jwtSecret);
      next();
    } catch {
      next(new ApiError(401, 'UNAUTHORIZED', 'Invalid or expired token'));
    }
  };
}
