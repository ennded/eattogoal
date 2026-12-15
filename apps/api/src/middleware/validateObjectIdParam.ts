import type { Request, Response, NextFunction } from 'express';
import { objectIdString } from '@eat2goal/shared';
import { ApiError } from './errorHandler.js';

export function validateObjectIdParam(
  req: Request,
  res: Response,
  next: NextFunction,
  value: string,
): void {
  if (!objectIdString.safeParse(value).success) {
    next(new ApiError(400, 'INVALID_ID', 'Must be a valid id'));
    return;
  }
  next();
}
