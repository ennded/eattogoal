import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ApiError } from './errorHandler.js';

export function requireAdmin(): RequestHandler {
  return function requireAdminMiddleware(req: Request, _res: Response, next: NextFunction): void {
    if (!req.user || req.user.role !== 'admin') {
      next(new ApiError(403, 'FORBIDDEN', 'Admin role required'));
      return;
    }
    next();
  };
}
