import { Router, type NextFunction, type Request, type Response } from 'express';
import jwt from 'jsonwebtoken';
import {
  deletionCodeSchema,
  deletionRetrySchema,
  otpSendRequestSchema,
  otpVerifyRequestSchema,
  type DeletionInfo,
  type DeletionResult,
} from '@eat2goal/shared';
import { ApiError } from '../../middleware/errorHandler.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { UserModel } from '../../models/User.js';
import type { AccountDeletion, DeletionOutcome } from '../../services/account/deleteAccount.js';
import type { OtpService } from '../../services/otp/otpService.js';
import { parseBody } from '../admin/validateBody.js';

export interface AccountRouterOptions {
  jwtSecret: string;
  otp: OtpService;
  deletion: AccountDeletion;
}

const smsText = (code: string) =>
  `${code} is your code to DELETE your Eat2Goal account for ever. Valid for 5 minutes. If you did not ask for this, ignore it and tell nobody.`;

type Handler = (req: Request, res: Response) => Promise<void>;
const handle = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res).catch(next);
};

/** Delete account: from the app (signed in), and from the public web page (phone number only). */
export function createAccountRouter({ jwtSecret, otp, deletion }: AccountRouterOptions): Router {
  const router = Router();
  const auth = requireAuth(jwtSecret);
  // Its own key: a retry token is never a login, and a login token is never a retry token.
  const retrySecret = `${jwtSecret}:account-deletion`;

  /** `retryToken` can only go on with this one deletion, which was confirmed with a code. */
  function sendOutcome(res: Response, userId: string, outcome: DeletionOutcome): void {
    const body: DeletionResult =
      outcome.status === 'deleted' ? outcome : { status: 'deleting', retryToken: jwt.sign({ sub: userId }, retrySecret, { expiresIn: '1d' }) };
    res.status(outcome.status === 'deleted' ? 200 : 202).json(body);
  }

  async function phoneOf(userId: string): Promise<string | undefined> {
    return (await UserModel.findById(userId, { phone: 1 }).lean())?.phone;
  }
  async function phoneOrRefuse(userId: string): Promise<string> {
    const phone = await phoneOf(userId);
    if (!phone) throw new ApiError(409, 'DELETION_NOT_AVAILABLE', 'Deleting an account that uses Google login is not available yet.');
    return phone;
  }

  // GET /account/deletion: what the app shows before it asks for a code
  router.get(
    '/deletion',
    auth,
    handle(async (req, res) => {
      const userId = req.user!.sub;
      const [phone, order] = await Promise.all([phoneOf(userId), deletion.orderState(userId)]);
      const body: DeletionInfo = { available: Boolean(phone), waitMessage: order.wait, note: order.note };
      res.json(body);
    }),
  );

  // POST /account/deletion/otp: a code to the user's own number. The number is never taken from the request.
  router.post(
    '/deletion/otp',
    auth,
    handle(async (req, res) => {
      const phone = await phoneOrRefuse(req.user!.sub);
      const { wait } = await deletion.orderState(req.user!.sub);
      if (wait) throw new ApiError(409, 'ORDER_IN_PROGRESS', wait);
      res.json(await otp.send(phone, 'delete_account', smsText));
    }),
  );

  // POST /account/deletion/confirm
  router.post(
    '/deletion/confirm',
    auth,
    handle(async (req, res) => {
      const userId = req.user!.sub;
      const { code } = parseBody(deletionCodeSchema, req.body);
      await otp.verify(await phoneOrRefuse(userId), 'delete_account', code);
      sendOutcome(res, userId, await deletion.start(userId));
    }),
  );

  // POST /account/deletion/retry: go on after a failure, without a new code
  router.post(
    '/deletion/retry',
    handle(async (req, res) => {
      const { retryToken } = parseBody(deletionRetrySchema, req.body);
      let userId: string;
      try {
        userId = String((jwt.verify(retryToken, retrySecret) as { sub?: string }).sub);
      } catch {
        throw new ApiError(401, 'UNAUTHORIZED', 'This took too long. Please start again.');
      }
      sendOutcome(res, userId, await deletion.resume(userId));
    }),
  );

  // POST /account/deletion/web/otp: a code goes to ANY number, so the answer, and the time it takes, never tell if the
  // number has an account.
  router.post(
    '/deletion/web/otp',
    handle(async (req, res) => {
      const { phone } = parseBody(otpSendRequestSchema, req.body);
      res.json(await otp.send(phone, 'delete_account', smsText));
    }),
  );

  // POST /account/deletion/web/confirm: "deleted" also when there was no account
  router.post(
    '/deletion/web/confirm',
    handle(async (req, res) => {
      const { phone, code } = parseBody(otpVerifyRequestSchema, req.body);
      await otp.verify(phone, 'delete_account', code);
      const user = await UserModel.findOne({ phone }, { _id: 1 }).lean();
      const userId = user?._id.toString() ?? '';
      sendOutcome(res, userId, user ? await deletion.start(userId) : { status: 'deleted', note: null });
    }),
  );

  return router;
}
