import { Router } from 'express';
import type { PublicConfig } from '@eat2goal/shared';

/** GET /config, without a login: the apps show only the login methods that are on. */
export function createConfigRouter(login: PublicConfig['login']): Router {
  const body: PublicConfig = { login };
  const router = Router();
  router.get('/config', (_req, res) => {
    // Not kept by a browser or proxy: after a change the old answer would show a login that is off.
    res.set('Cache-Control', 'no-store').json(body);
  });
  return router;
}
