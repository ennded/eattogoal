import { Router, type NextFunction, type Request, type Response } from 'express';
import jwt from 'jsonwebtoken';
import {
  deletionCodeSchema,
  deletionRetrySchema,
  googleAuthRequestSchema,
  otpSendRequestSchema,
  otpVerifyRequestSchema,
  type DeletionChallenge,
  type DeletionInfo,
  type DeletionResult,
} from '@eat2goal/shared';
import { ApiError } from '../../middleware/errorHandler.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { UserModel } from '../../models/User.js';
import type { AccountDeletion, DeletionOutcome } from '../../services/account/deleteAccount.js';
import { spendChallenge, startChallenge } from '../../services/account/googleChallenge.js';
import { googleOrRefuse, verifyGoogleToken } from '../../services/google/googleLogin.js';
import type { GoogleVerifier } from '../../services/google/GoogleVerifier.js';
import { otpOrRefuse, type OtpService } from '../../services/otp/otpService.js';
import { parseBody } from '../admin/validateBody.js';

export interface AccountRouterOptions {
  jwtSecret: string;
  /** Missing: phone login is off, so no code can be sent. */
  otp?: OtpService;
  deletion: AccountDeletion;
  /** Missing: Google login is off. */
  googleVerifier?: GoogleVerifier;
}

const smsText = (code: string) =>
  `${code} is your code to DELETE your Eat2Goal account for ever. Valid for 5 minutes. If you did not ask for this, ignore it and tell nobody.`;

type Handler = (req: Request, res: Response) => Promise<void>;
const handle = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res).catch(next);
};

/** Delete account: from the app (signed in), and from the public web page. Confirmed with an SMS code, or with Google. */
export function createAccountRouter({ jwtSecret, otp, deletion, googleVerifier }: AccountRouterOptions): Router {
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

  const loginOf = (userId: string) => UserModel.findById(userId, { phone: 1, googleId: 1 }).lean();
  async function phoneOrRefuse(userId: string): Promise<string> {
    const phone = (await loginOf(userId))?.phone;
    if (!phone) throw new ApiError(409, 'DELETION_NEEDS_GOOGLE', 'You log in with Google. Please confirm with Google.');
    return phone;
  }
  /** An account with a phone number confirms with a code, also when it has Google too. */
  async function googleIdOrRefuse(userId: string): Promise<string> {
    const login = await loginOf(userId);
    if (!login?.googleId || login.phone) throw new ApiError(409, 'DELETION_NEEDS_CODE', 'You log in with your phone number. Please confirm with a code.');
    return login.googleId;
  }

  /** Checks the Google token and uses up its challenge. Returns Google's account ID. */
  async function confirmedGoogleId(body: unknown, userId: string | null): Promise<string> {
    const { idToken } = parseBody(googleAuthRequestSchema, body);
    // 400, not 401: the login itself is fine, so the app must not renew it and send this again.
    const { sub, nonce } = await verifyGoogleToken(googleVerifier, idToken, 400);
    if (!(await spendChallenge(nonce, userId))) {
      throw new ApiError(400, 'DELETION_CHALLENGE_USED', 'This took too long or was already used. Please continue with Google again.');
    }
    return sub;
  }

  // GET /account/deletion: what the app shows before it asks for a code
  router.get(
    '/deletion',
    auth,
    handle(async (req, res) => {
      const userId = req.user!.sub;
      const [login, order] = await Promise.all([loginOf(userId), deletion.orderState(userId)]);
      const method = login?.phone ? 'phone' : 'google';
      const body: DeletionInfo = { available: Boolean(method === 'phone' ? otp : googleVerifier), method, waitMessage: order.wait, note: order.note };
      res.json(body);
    }),
  );

  // POST /account/deletion/otp: a code to the user's own number. The number is never taken from the request.
  router.post(
    '/deletion/otp',
    auth,
    handle(async (req, res) => {
      const phone = await phoneOrRefuse(req.user!.sub);
      const service = otpOrRefuse(otp);
      const { wait } = await deletion.orderState(req.user!.sub);
      if (wait) throw new ApiError(409, 'ORDER_IN_PROGRESS', wait);
      res.json(await service.send(phone, 'delete_account', smsText));
    }),
  );

  // POST /account/deletion/confirm
  router.post(
    '/deletion/confirm',
    auth,
    handle(async (req, res) => {
      const userId = req.user!.sub;
      const { code } = parseBody(deletionCodeSchema, req.body);
      const phone = await phoneOrRefuse(userId);
      await otpOrRefuse(otp).verify(phone, 'delete_account', code);
      sendOutcome(res, userId, await deletion.start(userId));
    }),
  );

  // POST /account/deletion/google/start: the nonce for a new Google sign-in. Works once, for 5 minutes, for this user only.
  router.post(
    '/deletion/google/start',
    auth,
    handle(async (req, res) => {
      const userId = req.user!.sub;
      googleOrRefuse(googleVerifier);
      await googleIdOrRefuse(userId);
      const { wait } = await deletion.orderState(userId);
      if (wait) throw new ApiError(409, 'ORDER_IN_PROGRESS', wait);
      const body: DeletionChallenge = { nonce: await startChallenge(userId) };
      res.json(body);
    }),
  );

  // POST /account/deletion/google/confirm
  router.post(
    '/deletion/google/confirm',
    auth,
    handle(async (req, res) => {
      const userId = req.user!.sub;
      const own = await googleIdOrRefuse(userId);
      if ((await confirmedGoogleId(req.body, userId)) !== own) {
        throw new ApiError(403, 'GOOGLE_ACCOUNT_MISMATCH', 'That is a different Google account. Nothing was deleted. Please choose the one you log in with.');
      }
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
      const service = otpOrRefuse(otp);
      const { phone } = parseBody(otpSendRequestSchema, req.body);
      res.json(await service.send(phone, 'delete_account', smsText));
    }),
  );

  // POST /account/deletion/web/confirm: "deleted" also when there was no account
  router.post(
    '/deletion/web/confirm',
    handle(async (req, res) => {
      const service = otpOrRefuse(otp);
      const { phone, code } = parseBody(otpVerifyRequestSchema, req.body);
      await service.verify(phone, 'delete_account', code);
      const user = await UserModel.findOne({ phone }, { _id: 1 }).lean();
      const userId = user?._id.toString() ?? '';
      sendOutcome(res, userId, user ? await deletion.start(userId) : { status: 'deleted', note: null });
    }),
  );

  // POST /account/deletion/web/google/start
  router.post(
    '/deletion/web/google/start',
    handle(async (_req, res) => {
      googleOrRefuse(googleVerifier);
      const body: DeletionChallenge = { nonce: await startChallenge(null) };
      res.json(body);
    }),
  );

  // POST /account/deletion/web/google/confirm: the Google account decides which account it is. Its owner has just signed
  // in, so it is safe to say that there is none.
  router.post(
    '/deletion/web/google/confirm',
    handle(async (req, res) => {
      const googleId = await confirmedGoogleId(req.body, null);
      const user = await UserModel.findOne({ googleId }, { _id: 1 }).lean();
      if (!user) throw new ApiError(404, 'NO_ACCOUNT', 'No Eat2Goal account uses this Google account. Nothing was deleted.');
      const userId = user._id.toString();
      sendOutcome(res, userId, await deletion.start(userId));
    }),
  );

  return router;
}
