import { z, ZodError } from 'zod';
import { ApiError } from '../../middleware/errorHandler.js';

export function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  try {
    return schema.parse(body);
  } catch (error) {
    if (error instanceof ZodError) {
      const message = error.issues
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join('; ');
      throw new ApiError(400, 'INVALID_BODY', message);
    }
    throw error;
  }
}
