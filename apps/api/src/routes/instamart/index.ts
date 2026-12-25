import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { objectIdString } from '@eat2goal/shared';
import { ApiError } from '../../middleware/errorHandler.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { validateObjectIdParam } from '../../middleware/validateObjectIdParam.js';
import { InstamartService, toApiError } from '../../services/instamart/service.js';
import { parseBody } from '../admin/validateBody.js';

const completeSchema = z.object({ code: z.string().min(20).max(200) });
const previewSchema = z.object({ addressId: z.string().trim().min(1).max(200) });
const fillSchema = z.object({
  /** The user saw the preview and said yes. */
  confirm: z.literal(true),
  /** "Please check" items the user chose to add anyway, by foodId. */
  include: z.array(objectIdString).max(200).default([]),
  /** The second yes: the cart already had items, and filling replaces them. */
  replaceCart: z.boolean().default(false),
});
const orderSchema = z.object({
  /** The user saw this bill and chose how to pay. */
  confirm: z.literal(true),
  billId: z.string().regex(/^[0-9a-f]{64}$/),
  paymentId: z.string().min(1).max(200),
});

type Handler = (req: Request, res: Response) => Promise<void>;
const handle = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res).catch((err: unknown) => next(toApiError(err)));
};

/** When INSTAMART_ENABLED is not true: every Instamart route says so. */
export function createInstamartDisabledRouter(): Router {
  const router = Router();
  router.use((_req, _res, next) =>
    next(new ApiError(404, 'FEATURE_DISABLED', 'Instamart is not available yet.')),
  );
  return router;
}

export function createInstamartRouter({
  jwtSecret,
  service,
}: {
  jwtSecret: string;
  service: InstamartService;
}): Router {
  const router = Router();
  const auth = requireAuth(jwtSecret);
  router.param('id', validateObjectIdParam);

  // Swiggy sends the browser here after login. No Eat2Goal login token: the state proves who started it,
  // and the tokens stay unusable until that same user completes the link from the app.
  router.get(
    '/callback',
    handle(async (req, res) => {
      const pick = (v: unknown) => (typeof v === 'string' ? v : undefined);
      const target = await service.handleCallback({
        code: pick(req.query.code),
        state: pick(req.query.state),
        error: pick(req.query.error),
      });
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.redirect(302, target);
    }),
  );

  router.post(
    '/connect',
    auth,
    handle(async (req, res) => {
      res.json(await service.startConnect(req.user!.sub));
    }),
  );

  router.post(
    '/connect/complete',
    auth,
    handle(async (req, res) => {
      const { code } = parseBody(completeSchema, req.body);
      res.json(await service.completeConnect(req.user!.sub, code));
    }),
  );

  router.get(
    '/status',
    auth,
    handle(async (req, res) => {
      res.json(await service.status(req.user!.sub));
    }),
  );

  router.delete(
    '/connection',
    auth,
    handle(async (req, res) => {
      await service.disconnect(req.user!.sub);
      res.status(204).send();
    }),
  );

  router.get(
    '/addresses',
    auth,
    handle(async (req, res) => {
      res.json({ items: await service.addresses(req.user!.sub) });
    }),
  );

  router.post(
    '/plans/:id/cart-preview',
    auth,
    handle(async (req, res) => {
      const { addressId } = parseBody(previewSchema, req.body);
      res.status(201).json(await service.preview(req.user!.sub, String(req.params.id), addressId));
    }),
  );

  router.post(
    '/cart-previews/:id/fill',
    auth,
    handle(async (req, res) => {
      const { include, replaceCart } = parseBody(fillSchema, req.body);
      res.json(await service.fill(req.user!.sub, String(req.params.id), { include, replaceCart }));
    }),
  );

  // Ordering. All three answer 404 CHECKOUT_DISABLED while INSTAMART_CHECKOUT_ENABLED is not true.
  router.get(
    '/cart-previews/:id/bill',
    auth,
    handle(async (req, res) => {
      res.json(await service.checkout.review(req.user!.sub, String(req.params.id)));
    }),
  );

  router.post(
    '/cart-previews/:id/order',
    auth,
    handle(async (req, res) => {
      const { billId, paymentId } = parseBody(orderSchema, req.body);
      res
        .status(201)
        .json(
          await service.checkout.placeOrder(req.user!.sub, String(req.params.id), {
            billId,
            paymentId,
          }),
        );
    }),
  );

  router.get(
    '/orders/:id',
    auth,
    handle(async (req, res) => {
      res.json(await service.checkout.order(req.user!.sub, String(req.params.id)));
    }),
  );

  return router;
}
