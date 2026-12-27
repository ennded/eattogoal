import { Schema, model } from 'mongoose';

/**
 * - checking: blocked, looking for an open Swiggy order. Nothing is deleted yet.
 * - deleting: the data is being deleted. A failure leaves it here, and it is tried again.
 * - recheck: all deleted. Looked at once more a little later, for a request that was still running.
 * - done: finished. The row stays about a day, so old logins stay blocked.
 */
export type DeletionState = 'checking' | 'deleting' | 'recheck' | 'done';

/** Blocks an account that is deleted or being deleted. Holds the random account id only: nothing about the person. */
export interface AccountDeletionDocument {
  /** The user id, as text. */
  _id: string;
  state: DeletionState;
  /** When the state was set. */
  since: Date;
  /** Only when done. An unfinished deletion never expires. */
  expiresAt?: Date;
}

const accountDeletionSchema = new Schema<AccountDeletionDocument>({
  _id: { type: String, required: true },
  state: { type: String, enum: ['checking', 'deleting', 'recheck', 'done'], required: true },
  since: { type: Date, required: true },
  expiresAt: { type: Date, expires: 0 },
});

export const AccountDeletionModel = model<AccountDeletionDocument>('AccountDeletion', accountDeletionSchema);
