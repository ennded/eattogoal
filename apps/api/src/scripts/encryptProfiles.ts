import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { keyFingerprint, useHealthKeyOfEnv } from '../services/healthVault.js';
import { encryptOldPlans } from '../services/planner/builtWith.js';
import { countOldHealthAnswers, deleteOldHealthAnswers, encryptOldProfiles } from '../services/profile/profileStore.js';
import { askInTerminal, runOnDatabase } from './safeApply.js';

/**
 * Encrypts the body and health answers that were saved before encryption, and the target numbers of older plans. It also
 * deletes the old detailed health answers, which nothing reads. Safe to run again: what is encrypted stays as it is.
 *
 *   npm run encrypt-profiles --workspace=@eat2goal/api                 shows what would change, writes nothing
 *   npm run encrypt-profiles --workspace=@eat2goal/api -- --apply      asks for "yes", then saves
 *
 * It uses MONGODB_URI and HEALTH_ENCRYPTION_KEY, also in production. The fingerprint must be the one in the start log of the
 * API. Stop an API version from before the encryption first: it cannot read encrypted profiles.
 * It makes NO backup, because that would be a file with everyone's answers, which deleting an account never reaches. Instead
 * every row is encrypted in memory, opened again and compared before one write replaces it. It never prints an answer.
 */
export async function encryptProfiles(keyHex: string, apply: boolean, { ask = askInTerminal, log = console.log }: { ask?: typeof askInTerminal; log?: (line: string) => void } = {}): Promise<boolean> {
  const profiles = await encryptOldProfiles(false);
  const plans = await encryptOldPlans(false);
  const oldAnswers = await countOldHealthAnswers();
  log(`Key fingerprint: ${keyFingerprint(keyHex)}`);
  log(`Profiles: ${profiles.old} to encrypt, ${profiles.encrypted} encrypted already`);
  log(`Plans: ${plans.old} to encrypt, ${plans.encrypted} encrypted already`);
  log(`Old detailed health answers (healthAnswersEncrypted) to delete: ${oldAnswers}`);
  const bad = profiles.unreadable + plans.unreadable;
  if (bad > 0) throw new Error(`${bad} rows cannot be read: the key is wrong, or they are damaged. Nothing was changed`);
  if (profiles.old + plans.old + oldAnswers === 0) {
    log('There is nothing to do.');
    return false;
  }
  if (!apply) {
    log('Nothing was saved. Add -- --apply to save.');
    return false;
  }
  const question =
    `Type yes to encrypt ${profiles.old} profiles and ${plans.old} plans` +
    (oldAnswers > 0 ? `, and to delete ${oldAnswers} old detailed health answers. They will be deleted forever` : '') +
    '. There is no backup: ';
  if ((await ask(question)).trim() !== 'yes') {
    log('Nothing was saved.');
    return false;
  }
  const savedProfiles = await encryptOldProfiles(true);
  const savedPlans = await encryptOldPlans(true);
  const deleted = oldAnswers > 0 ? await deleteOldHealthAnswers() : 0;
  log(`Saved: ${savedProfiles.old - savedProfiles.changedMeanwhile} profiles and ${savedPlans.old - savedPlans.changedMeanwhile} plans encrypted, ${deleted} old health answers deleted.`);
  const left = (await encryptOldProfiles(false)).old + (await encryptOldPlans(false)).old;
  log(left === 0 ? 'Checked: no old profile or plan is left.' : `${left} old rows are left. Run this again.`);
  return true;
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  // Shows the name of the database first.
  await runOnDatabase(async () => {
    await encryptProfiles(useHealthKeyOfEnv(), process.argv.includes('--apply'));
  });
}
