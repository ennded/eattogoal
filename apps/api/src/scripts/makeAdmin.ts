/**
 * Usage: tsx src/scripts/makeAdmin.ts +91XXXXXXXXXX
 * Makes the user with that phone number an admin.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { UserModel } from '../models/User.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
dotenv.config({ path: path.join(repoRoot, '.env') });

const phone = process.argv[2];
if (!phone) {
  console.error('Usage: tsx src/scripts/makeAdmin.ts +91XXXXXXXXXX');
  process.exit(1);
}

const mongoUri = process.env['MONGODB_URI'];
if (!mongoUri) {
  console.error('MONGODB_URI env var is required');
  process.exit(1);
}

await mongoose.connect(mongoUri);

const user = await UserModel.findOneAndUpdate({ phone }, { role: 'admin' }, { returnDocument: 'after' });
if (!user) {
  console.error(`No user found with phone ${phone}`);
  await mongoose.disconnect();
  process.exit(1);
}

console.log(`User ${phone} (id: ${user._id.toString()}) is now an admin.`);
await mongoose.disconnect();
