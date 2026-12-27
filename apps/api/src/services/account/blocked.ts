import { AccountDeletionModel } from '../../models/AccountDeletion.js';

/** Is this account deleted, or being deleted? Then no login of it may do anything. */
export async function isAccountBlocked(userId: string): Promise<boolean> {
  return (await AccountDeletionModel.exists({ _id: String(userId) })) !== null;
}
