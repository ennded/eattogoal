import { Types } from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountDeletionModel } from '../models/AccountDeletion.js';
import { UserModel } from '../models/User.js';
import { clearMongoCollections, startMongoMemory, stopMongoMemory } from '../test/mongoMemory.js';
import { makeAdmin } from './makeAdmin.js';

const PHONE = '+919900000021';
let lines: string[];
let questions: string[];
let googleUser: string;
let phoneUser: string;
const options = (answer: string) => ({ log: (line: string) => void lines.push(line), ask: async (q: string) => (questions.push(q), answer) });
const admins = async () => (await UserModel.find({ role: 'admin' }).lean()).map((u) => u._id.toString());

beforeAll(startMongoMemory, 300_000);
beforeEach(async () => {
  await clearMongoCollections();
  [lines, questions] = [[], []];
  const createdAt = new Date('2026-12-30T10:00:00Z');
  googleUser = (await UserModel.create({ googleId: 'mock-google-1', createdAt }))._id.toString();
  phoneUser = (await UserModel.create({ phone: PHONE, createdAt }))._id.toString();
});
afterAll(stopMongoMemory);

describe('makeAdmin', () => {
  it('by account ID: shows the database, the account, its date and login method, and then asks', async () => {
    expect(await makeAdmin(googleUser, options('yes'))).toBe(true);
    expect(lines.slice(0, 4)).toEqual(['Database: test', `Account: ${googleUser}`, 'Made on: 2026-12-30', 'Logs in with: Google']);
    expect(questions).toHaveLength(1);
    expect(await admins()).toEqual([googleUser]);
    expect(lines.join()).not.toContain('mock-google-1');
  });

  it('by phone number, of which it shows only the end', async () => {
    expect(await makeAdmin(PHONE, options('yes'))).toBe(true);
    expect(lines).toContain('Logs in with: phone number that ends in 0021');
    expect(lines.join()).not.toContain(PHONE);
    expect(await admins()).toEqual([phoneUser]);
  });

  it.each(['', 'y', 'YES', 'no'])('the answer "%s" changes nothing', async (answer) => {
    expect(await makeAdmin(googleUser, options(answer))).toBe(false);
    expect(await admins()).toEqual([]);
  });

  it.each([undefined, 'someone@example.com', '9900000021', '123', 'mock-google-1'])('refuses "%s", which is no ID and no phone number', async (who) => {
    await expect(makeAdmin(who, options('yes'))).rejects.toThrow(/account ID/);
    expect(questions).toEqual([]);
  });

  it('no such account: says so and never asks', async () => {
    await expect(makeAdmin(new Types.ObjectId().toString(), options('yes'))).rejects.toThrow(/No account found/);
    await expect(makeAdmin('+919900000099', options('yes'))).rejects.toThrow(/No account found/);
    expect(questions).toEqual([]);
  });

  it('two accounts for one phone number: changes neither', async () => {
    const find = vi.spyOn(UserModel, 'find').mockReturnValueOnce({ limit: () => ({ lean: async () => [{ _id: googleUser }, { _id: phoneUser }] }) } as never);
    await expect(makeAdmin(PHONE, options('yes'))).rejects.toThrow(/More than one/);
    find.mockRestore();
    expect(questions).toEqual([]);
    expect(await admins()).toEqual([]);
  });

  it('an account that is being deleted is refused, and an admin stays as it is', async () => {
    await AccountDeletionModel.create({ _id: googleUser, state: 'deleting', since: new Date() });
    await expect(makeAdmin(googleUser, options('yes'))).rejects.toThrow(/being deleted/);
    await UserModel.updateOne({ _id: phoneUser }, { role: 'admin' });
    expect(await makeAdmin(phoneUser, options('yes'))).toBe(false);
    expect(questions).toEqual([]);
  });
});
