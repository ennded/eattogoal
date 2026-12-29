import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { applyWithBackup, readBackup, runOnDevDatabase, type ApplyOptions } from './safeApply.js';

/**
 * Puts foods, recipes and grocery items back as they were in a backup. No other collection is touched. Documents added
 * after the backup are removed from these three collections. What is there now is saved in a new backup first.
 *
 *   npm run restore-backup --workspace=@eat2goal/api -- --from backups/<folder>            shows what would change, writes nothing
 *   npm run restore-backup --workspace=@eat2goal/api -- --from backups/<folder> --apply    asks for "yes", then restores
 */
export async function restoreBackup(folder: string, apply: boolean, options: Pick<ApplyOptions, 'ask' | 'log' | 'backupRoot'> = {}): Promise<boolean> {
  const log = options.log ?? console.log;
  const db = mongoose.connection.db!;
  const { manifest, collections } = await readBackup(folder);
  if (manifest.database !== db.databaseName) throw new Error(`This backup is of "${manifest.database}", not "${db.databaseName}"`);
  let changes = 0;
  for (const [name, docs] of collections) {
    const newer = await db.collection(name).countDocuments({ _id: { $nin: docs.map((d) => d._id) } });
    log(`${name}: ${docs.length} to put back, ${newer} newer ones to remove`);
    changes += docs.length + newer;
  }
  if (!apply) {
    log('Nothing was saved. Add --apply to restore.');
    return false;
  }
  return applyWithBackup({
    ...options,
    changes,
    reason: 'restore',
    write: async () => {
      for (const [name, docs] of collections) {
        if (docs.length > 0) await db.collection(name).bulkWrite(docs.map((d) => ({ replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true } })));
        await db.collection(name).deleteMany({ _id: { $nin: docs.map((d) => d._id) } });
      }
    },
  });
}

async function main(): Promise<void> {
  const at = process.argv.indexOf('--from');
  const folder = at < 0 ? undefined : process.argv[at + 1];
  if (!folder || folder.startsWith('--')) throw new Error('Add --from with the backup folder');
  await restoreBackup(path.resolve(process.env.INIT_CWD ?? '.', folder), process.argv.includes('--apply'));
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await runOnDevDatabase(main);
