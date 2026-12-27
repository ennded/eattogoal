import { Types } from 'mongoose';
import type { Logger } from 'pino';
import { ApiError } from '../../middleware/errorHandler.js';
import { AccountDeletionModel, type DeletionState } from '../../models/AccountDeletion.js';
import { InstamartOrderModel } from '../../models/Instamart.js';
import { RefreshSessionModel } from '../../models/RefreshSession.js';
import { UserModel } from '../../models/User.js';
import type { InstamartService } from '../instamart/service.js';
import { isAccountBlocked } from './blocked.js';
import { deleteUserData } from './userData.js';

export { isAccountBlocked };

/** An order that was never confirmed stops blocking a deletion after this long. */
export const STUCK_ORDER_MS = 24 * 60 * 60 * 1000;
/** An order that was not sent to Swiggy by now never will be. */
const NEVER_SENT_MS = 2 * 60 * 1000;
/** A check that takes longer was cut off (the server stopped). */
const CHECK_CUT_OFF_MS = 2 * 60 * 1000;
/** Longer than any request runs: after this, nothing old can write data for the account any more. */
export const RECHECK_AFTER_MS = 5 * 60 * 1000;
/** Longer than a login token works. */
const KEEP_BLOCKED_MS = 24 * 60 * 60 * 1000;
const RESUME_EVERY_MS = 5 * 60 * 1000;

const WAIT_MESSAGE =
  'You have a Swiggy order in progress. Please wait until it is finished, then delete your account. If Swiggy does not confirm it, you can go on 24 hours after you ordered.';
const OLD_ORDER_NOTE =
  'We could not confirm if your last Swiggy order was placed. Deleting your Eat2Goal account does not cancel it. Please check your orders in the Swiggy app.';

export type DeletionOutcome = { status: 'deleted'; note: string | null } | { status: 'deleting' };

interface Options {
  /** Missing: Instamart is off. Its saved data is deleted all the same. */
  instamart?: InstamartService;
  logger: Logger;
  now?: () => Date;
}

/**
 * Deletes an account: block it, look for an open Swiggy order, log out everywhere, delete the data, the user last.
 * Every step can run again. A deletion that failed goes on when the user tries again, when the user logs in, when the
 * server starts, and every few minutes while it runs.
 */
export class AccountDeletion {
  private readonly now: () => Date;

  constructor(private readonly options: Options) {
    this.now = options.now ?? (() => new Date());
  }

  private ago = (ms: number) => new Date(this.now().getTime() - ms);

  /** Orders that may still be on their way: `wait` while one is in progress, `note` for old ones nobody confirmed. */
  async orderState(userId: string): Promise<{ wait: string | null; note: string | null }> {
    const { instamart } = this.options;
    const unsettled = { userId, status: { $in: ['placing', 'awaiting_payment', 'unknown'] } } as const;
    if (instamart) {
      // Ask Swiggy first: it may be finished by now. No answer is fine, the 24 hours still count.
      for (const { _id } of await InstamartOrderModel.find({ ...unsettled, active: true }).select('_id').lean()) {
        try {
          await instamart.checkout.order(userId, _id.toString());
        } catch {
          // Swiggy is down, not connected, or ordering is off.
        }
      }
    }
    const orders = (await InstamartOrderModel.find(unsettled).select('sentAt startedAt').lean()).filter(
      // Never sent: nothing was ordered.
      (order) => order.sentAt || order.startedAt > this.ago(NEVER_SENT_MS),
    );
    if (orders.some((order) => order.startedAt > this.ago(STUCK_ORDER_MS))) return { wait: WAIT_MESSAGE, note: null };
    return { wait: null, note: orders.length > 0 ? OLD_ORDER_NOTE : null };
  }

  /** Starts a deletion the user confirmed with a code. Throws ORDER_IN_PROGRESS when it has to wait. */
  async start(userId: string): Promise<DeletionOutcome> {
    // First, so that nothing new can start: no order, and no request that writes data again.
    await AccountDeletionModel.updateOne(
      { _id: userId },
      { $setOnInsert: { state: 'checking', since: this.now() } },
      { upsert: true },
    );
    return this.resume(userId);
  }

  /** Goes on with a deletion that was started. Never starts one. */
  async resume(userId: string): Promise<DeletionOutcome> {
    let step = 'read';
    try {
      const row = await AccountDeletionModel.findById(userId).lean();
      if (!row || row.state === 'recheck' || row.state === 'done') return { status: 'deleted', note: null };
      step = 'order';
      const { wait, note } = await this.orderState(userId);
      if (row.state === 'checking') {
        if (wait) {
          // Nothing was deleted yet: the user can use the account again.
          await AccountDeletionModel.deleteOne({ _id: userId, state: 'checking' });
          throw new ApiError(409, 'ORDER_IN_PROGRESS', wait);
        }
        await this.move(userId, 'checking', 'deleting');
      }
      step = 'data';
      await this.wipe(userId);
      await this.move(userId, 'deleting', 'recheck');
      return { status: 'deleted', note };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      this.logFailure(userId, step, err);
      return { status: 'deleting' };
    }
  }

  /** At login. True: the account was being deleted, and is gone now. */
  async finishIfBlocked(userId: string): Promise<boolean> {
    if (!(await isAccountBlocked(userId))) return false;
    try {
      if ((await this.resume(userId)).status === 'deleted') return true;
    } catch (err) {
      // An open Swiggy order stopped the deletion before anything was deleted: the account is open again.
      if (err instanceof ApiError && err.code === 'ORDER_IN_PROGRESS') return false;
      throw err;
    }
    throw new ApiError(503, 'DELETION_UNFINISHED', 'We are still deleting your old account. Please try again in a few minutes.');
  }

  /** Every deletion that was cut off or has to be looked at once more. One that fails does not stop the others. */
  async resumeAll(): Promise<void> {
    const rows = await AccountDeletionModel.find({
      $or: [
        { state: 'deleting' },
        { state: 'checking', since: { $lte: this.ago(CHECK_CUT_OFF_MS) } },
        { state: 'recheck', since: { $lte: this.ago(RECHECK_AFTER_MS) } },
      ],
    }).lean();
    for (const { _id: userId, state } of rows) {
      try {
        if (state !== 'recheck') {
          await this.resume(userId);
          continue;
        }
        await this.wipe(userId);
        await this.move(userId, 'recheck', 'done', { expiresAt: new Date(this.now().getTime() + KEEP_BLOCKED_MS) });
      } catch (err) {
        // An open order: the account was unblocked, and the user can ask again.
        if (!(err instanceof ApiError)) this.logFailure(userId, state, err);
      }
    }
  }

  private async wipe(userId: string): Promise<void> {
    // Log out every device: app logins have a row, web logins a version number.
    await RefreshSessionModel.deleteMany({ userId });
    await UserModel.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
    await this.options.instamart?.endSessions(userId);
    await deleteUserData(new Types.ObjectId(userId));
  }

  private async move(userId: string, from: DeletionState, to: DeletionState, extra: { expiresAt?: Date } = {}): Promise<void> {
    await AccountDeletionModel.updateOne({ _id: userId, state: from }, { $set: { state: to, since: this.now(), ...extra } });
  }

  /** The random id and the kind of error only: a database message can hold a phone number. */
  private logFailure(userId: string, step: string, err: unknown): void {
    this.options.logger.error({ userId, step, error: err instanceof Error ? err.name : 'unknown' }, 'Account deletion not finished, it will be tried again');
  }
}

/** Finishes cut-off deletions each time the database connects (so at every server start), and every few minutes after that. */
export function keepDeletionsGoing(
  deletion: Pick<AccountDeletion, 'resumeAll'>,
  connection: { readyState: number; on: (event: 'connected', run: () => void) => unknown },
): () => void {
  const run = () => {
    // Without a database there is nothing to do: it runs again when it connects.
    if (connection.readyState === 1) deletion.resumeAll().catch(() => undefined);
  };
  connection.on('connected', run);
  run();
  const timer = setInterval(run, RESUME_EVERY_MS);
  timer.unref();
  return () => clearInterval(timer);
}
