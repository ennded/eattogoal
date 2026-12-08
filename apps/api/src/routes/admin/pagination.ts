import { z, ZodError } from 'zod';
import { ApiError } from '../../middleware/errorHandler.js';

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  q: z.string().min(1).optional(),
});

export function parseQuery<T>(schema: z.ZodType<T>, query: unknown): T {
  try {
    return schema.parse(query);
  } catch (error) {
    if (error instanceof ZodError) {
      const message = error.issues
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join('; ');
      throw new ApiError(400, 'INVALID_QUERY', message);
    }
    throw error;
  }
}
