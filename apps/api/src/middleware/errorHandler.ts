import type { NextFunction, Request, Response } from 'express';
import type { Logger } from 'pino';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function createErrorHandler(logger: Logger, isProduction: boolean) {
  return function errorHandler(
    err: unknown,
    _req: Request,
    res: Response,
    _next: NextFunction,
  ): void {
    const isApiError = err instanceof ApiError;
    const status = isApiError ? err.status : 500;
    const code = isApiError ? err.code : 'INTERNAL_ERROR';
    const message =
      isApiError || !isProduction
        ? err instanceof Error
          ? err.message
          : 'Unknown error'
        : 'Something went wrong';

    logger.error({ err, status, code }, 'Request error');

    res.status(status).json({
      error: { code, message },
    });
  };
}
