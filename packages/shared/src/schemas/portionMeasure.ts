import { z } from 'zod';
import { objectIdString } from './ids.js';

export const portionMeasureInputSchema = z
  .object({
    name: z.string().min(1).max(100),
    grams: z.number().positive().optional(),
    ml: z.number().positive().optional(),
    /** false means the gram/ml equivalent is a rough guess, shown to admins as [MEASURE]. */
    measured: z.boolean().default(false),
  })
  .refine((value) => value.grams !== undefined || value.ml !== undefined, {
    message: 'A portion measure needs grams or ml',
    path: ['grams'],
  });
export type PortionMeasureInput = z.infer<typeof portionMeasureInputSchema>;

export const portionMeasureUpdateSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  grams: z.number().positive().optional(),
  ml: z.number().positive().optional(),
  measured: z.boolean().optional(),
});
export type PortionMeasureUpdate = z.infer<typeof portionMeasureUpdateSchema>;

export const portionMeasureSchema = z.object({
  id: objectIdString,
  name: z.string(),
  grams: z.number().positive().optional(),
  ml: z.number().positive().optional(),
  measured: z.boolean(),
});
export type PortionMeasure = z.infer<typeof portionMeasureSchema>;
