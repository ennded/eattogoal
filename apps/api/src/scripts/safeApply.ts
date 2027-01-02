import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';

// What every command that changes the recipe data does first: say what it will change and where, wait for a typed "yes",
// and save a backup. Used by update-recipes, approve-recipes and restore-backup.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
/** Git-ignored. */
export const BACKUP_ROOT = path.join(repoRoot, 'backups');
/** The collections these commands write to. No user data. */
export const BACKUP_COLLECTIONS = ['foods', 'recipes', 'groceryitems'] as const;

const { EJSON } = mongoose.mongo.BSON;

interface Manifest {
  database: string;
  takenAt: string;
  counts: Record<string, number>;
}

/** Saves the three collections in a new folder and reads them back. Throws if anything is not as it should be. */
export async function backupRecipeData(root: string, reason: string, now = new Date()): Promise<string> {
  const db = mongoose.connection.db!;
  const safe = (text: string) => text.replace(/[^\w-]+/g, '-');
  const folder = path.join(root, `${safe(db.databaseName)}-${safe(now.toISOString())}-before-${safe(reason)}`);
  await mkdir(root, { recursive: true });
  await mkdir(folder); // throws if it exists: a backup is never overwritten
  const counts: Manifest['counts'] = {};
  for (const name of BACKUP_COLLECTIONS) {
    const docs = await db.collection(name).find().sort({ _id: 1 }).toArray();
    await writeFile(path.join(folder, `${name}.json`), EJSON.stringify(docs, { relaxed: false }));
    counts[name] = docs.length;
  }
  // Last: a folder without a manifest is not a complete backup.
  await writeFile(path.join(folder, 'manifest.json'), JSON.stringify({ database: db.databaseName, takenAt: now.toISOString(), counts } satisfies Manifest, null, 2));
  await readBackup(folder);
  return folder;
}

/** Every document of a backup, checked against its manifest. */
export async function readBackup(folder: string) {
  const manifest = JSON.parse(await readFile(path.join(folder, 'manifest.json'), 'utf-8')) as Manifest;
  const collections = new Map<string, mongoose.mongo.BSON.Document[]>();
  for (const name of BACKUP_COLLECTIONS) {
    const docs = EJSON.parse(await readFile(path.join(folder, `${name}.json`), 'utf-8'), { relaxed: false }) as mongoose.mongo.BSON.Document[];
    if (docs.length !== manifest.counts[name]) throw new Error(`${name}.json has ${docs.length} documents, expected ${manifest.counts[name]}`);
    collections.set(name, docs);
  }
  return { manifest, collections };
}

/** Asks in the terminal. No terminal, or closed input, is an empty answer, so nothing is saved. */
export function askInTerminal(question: string): Promise<string> {
  return new Promise((resolve) => {
    const terminal = createInterface({ input: process.stdin, output: process.stdout });
    terminal.on('close', () => resolve(''));
    terminal.question(question, (answer) => {
      resolve(answer);
      terminal.close();
    });
  });
}

export interface ApplyOptions {
  /** How many documents will be added or changed. */
  changes: number;
  /** For the name of the backup folder. */
  reason: string;
  write: () => Promise<unknown>;
  ask?: (question: string) => Promise<string>;
  log?: (line: string) => void;
  backupRoot?: string;
}

/** Database name and number of changes, then a typed "yes", then a backup, then the write. True: it was saved. */
export async function applyWithBackup({ changes, reason, write, ask = askInTerminal, log = console.log, backupRoot = BACKUP_ROOT }: ApplyOptions): Promise<boolean> {
  log(`\nDatabase: ${mongoose.connection.name}`);
  log(`Changes: ${changes}`);
  if (changes === 0) {
    log('There is nothing to save.');
    return false;
  }
  if ((await ask('Type yes to save these changes: ')).trim() !== 'yes') {
    log('Nothing was saved.');
    return false;
  }
  log(`Backup: ${await backupRecipeData(backupRoot, reason)}`);
  await write();
  log('Saved.');
  return true;
}

/** An error message without a connection string or a host name in it. */
export function safeMessage(error: unknown, uri = process.env.MONGODB_URI): string {
  let text = error instanceof Error ? error.message : String(error);
  if (uri) text = text.split(uri).join('[database]');
  return text.replace(/mongodb(\+srv)?:\/\/\S+/gi, '[database]').replace(/[\w.-]+\.mongodb\.net(:\d+)?/gi, '[database]');
}

/** Runs a command on the database of the root .env. Never in production: new prices are mock prices. */
export const runOnDevDatabase = (command: () => Promise<void>): Promise<void> => runOnDatabase(command, false);

/** The same, with or without production. On a host without .env the values come from its environment. */
export async function runOnDatabase(command: () => Promise<void>, inProduction = true): Promise<void> {
  try {
    dotenv.config({ path: path.join(repoRoot, '.env'), quiet: true });
    if (!inProduction && process.env.NODE_ENV === 'production') throw new Error('This command is not for production.');
    if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is missing');
    // Without this, connecting creates missing collections and indexes, also in a preview.
    await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false });
    console.log(`Database: ${mongoose.connection.name}\n`);
    await command();
  } catch (error) {
    console.error('Failed:', safeMessage(error));
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}
