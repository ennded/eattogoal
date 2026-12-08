import { Router } from 'express';
import { healthResponseSchema } from '@eat2goal/shared';
import { getDbStatus } from '../db/connect.js';
import { API_VERSION } from '../config/constants.js';

export const healthRouter = Router();

healthRouter.get('/health', (_req, res) => {
  const payload = healthResponseSchema.parse({
    status: 'ok',
    db: getDbStatus(),
    version: API_VERSION,
    time: new Date().toISOString(),
  });

  res.status(200).json(payload);
});
