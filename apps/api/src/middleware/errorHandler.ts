import type { NextFunction, Request, Response } from 'express';
import type { Logger } from 'pino';
import { safeError } from './safeError.js';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** Extra facts for the app, for example how many items a cart already has. Never secrets. */
  readonly details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** What the JSON reader of Express refuses. Its own message repeats a part of the body, so the answer is a fixed text. */
const BODY_ERRORS: Record<string, ApiError> = {
  'entity.parse.failed': new ApiError(400, 'INVALID_JSON', 'The request is not valid JSON.'),
  'entity.too.large': new ApiError(413, 'BODY_TOO_LARGE', 'The request is too large.'),
};
const UNEXPECTED = new ApiError(500, 'INTERNAL_ERROR', 'Something went wrong');

export function createErrorHandler(logger: Logger) {
  return function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
    const known = err instanceof ApiError ? err : BODY_ERRORS[String((err as { type?: unknown } | null)?.type)];
    const { status, code, message, details } = known ?? UNEXPECTED;

    logger.error({ err: safeError(err), status, code }, 'Request error');

    res.status(status).json({
      error: details ? { code, message, details } : { code, message },
    });
  };
}
