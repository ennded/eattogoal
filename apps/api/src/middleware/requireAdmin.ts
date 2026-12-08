import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ApiError } from './errorHandler.js';

const ADMIN_API_KEY_HEADER = 'x-admin-api-key';

/** TODO Feature 4: replace with real admin auth (JWT + role check); this is a stand-in. */
export function requireAdmin(adminApiKey: string): RequestHandler {
  return function requireAdminMiddleware(req: Request, _res: Response, next: NextFunction): void {
    const providedKey = req.header(ADMIN_API_KEY_HEADER);

    if (!providedKey || providedKey !== adminApiKey) {
      next(new ApiError(401, 'UNAUTHORIZED', 'A valid admin API key is required'));
      return;
    }

    next();
  };
}
