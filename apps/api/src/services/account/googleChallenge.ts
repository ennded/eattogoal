import { createHash, randomBytes } from 'node:crypto';
import { DeletionChallengeModel } from '../../models/DeletionChallenge.js';

export const CHALLENGE_TTL_MS = 5 * 60 * 1000;
/** Marks a nonce of a deletion, so that such a Google token can never log in. */
const NONCE_PREFIX = 'delete-account-';

const idOf = (nonce: string) => createHash('sha256').update(nonce).digest('hex');

/** `userId` null: the public web page, where nobody is signed in. */
export async function startChallenge(userId: string | null): Promise<string> {
  const nonce = `${NONCE_PREFIX}${randomBytes(32).toString('hex')}`;
  await DeletionChallengeModel.create({ _id: idOf(nonce), ...(userId ? { userId } : {}), expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS) });
  return nonce;
}

/** True once for each challenge, in time and for the same user. One database step, so two requests at once cannot both use it. */
export async function spendChallenge(nonce: string | undefined, userId: string | null): Promise<boolean> {
  if (!isDeletionNonce(nonce)) return false;
  // `userId: null` finds only challenges without a user.
  return (await DeletionChallengeModel.findOneAndDelete({ _id: idOf(nonce), userId, expiresAt: { $gt: new Date() } }).lean()) !== null;
}

export function isDeletionNonce(nonce: string | undefined): nonce is string {
  return nonce?.startsWith(NONCE_PREFIX) ?? false;
}
