import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose, { Types } from 'mongoose';
import { UserModel } from '../models/User.js';
import { isAccountBlocked } from '../services/account/deleteAccount.js';
import { askInTerminal, safeMessage } from './safeApply.js';

/**
 * Makes one account an admin, by its account ID or its phone number. It shows the account and waits for a typed "yes".
 * The ID is on the page /admin: sign in there with the account that should be admin, and copy it.
 *
 *   npm run make-admin --workspace=@eat2goal/api -- 65f0c0ffee0123456789abcd
 *   npm run make-admin --workspace=@eat2goal/api -- +91XXXXXXXXXX
 *
 * It uses MONGODB_URI, and works in production too: the first admin has to come from somewhere.
 */
export async function makeAdmin(who: string | undefined, { ask = askInTerminal, log = console.log }: { ask?: typeof askInTerminal; log?: (line: string) => void } = {}): Promise<boolean> {
  log(`Database: ${mongoose.connection.name}`);
  const byId = /^[0-9a-f]{24}$/i.test(who ?? '');
  if (!byId && !/^\+91[6-9]\d{9}$/.test(who ?? '')) throw new Error('Add an account ID (24 characters, from the page /admin) or a phone number such as +91XXXXXXXXXX');

  const found = await UserModel.find(byId ? { _id: new Types.ObjectId(who) } : { phone: who }).limit(2).lean();
  const [user] = found;
  if (!user) throw new Error('No account found. Check that this is the right database');
  if (found.length > 1) throw new Error('More than one account found. Nothing was changed');
  const id = user._id.toString();
  if (await isAccountBlocked(id)) throw new Error('This account is being deleted. Nothing was changed');

  const methods = [user.phone ? `phone number that ends in ${user.phone.slice(-4)}` : '', user.googleId ? 'Google' : ''].filter(Boolean);
  log(`Account: ${id}`);
  log(`Made on: ${user.createdAt.toISOString().slice(0, 10)}`);
  log(`Logs in with: ${methods.join(' and ') || 'nothing'}`);
  if (user.role === 'admin') {
    log('This account is an admin already.');
    return false;
  }
  if ((await ask('Type yes to make this account an admin: ')).trim() !== 'yes') {
    log('Nothing was changed.');
    return false;
  }
  const { modifiedCount } = await UserModel.updateOne({ _id: user._id, role: 'user' }, { $set: { role: 'admin' } });
  if (modifiedCount !== 1) throw new Error('The account changed in the meantime. Nothing was saved');
  log('Done. This account is now an admin. Load the page /admin again.');
  return true;
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../.env'), quiet: true });
    if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is missing');
    await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false });
    await makeAdmin(process.argv[2]);
  } catch (error) {
    console.error('Failed:', safeMessage(error));
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}
