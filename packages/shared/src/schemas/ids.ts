import { z } from 'zod';

/** A MongoDB ObjectId, represented as its 24-char hex string form. */
export const objectIdString = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Must be a valid id');
