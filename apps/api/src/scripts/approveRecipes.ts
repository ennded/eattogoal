import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RecipeModel } from '../models/Recipe.js';
import { applyWithBackup, runOnDevDatabase, type ApplyOptions } from './safeApply.js';

/**
 * Approves only the home recipes on a list that the owner confirmed. The list is a text file with one dish name per line,
 * exactly as in the app. Empty lines and lines that start with # are skipped. One wrong name: nothing is approved.
 *
 *   npm run approve-recipes --workspace=@eat2goal/api                                    lists the home recipes that are still draft
 *   npm run approve-recipes --workspace=@eat2goal/api -- --list my-list.txt              shows what would change, writes nothing
 *   npm run approve-recipes --workspace=@eat2goal/api -- --list my-list.txt --apply      asks for "yes", makes a backup, then saves it
 */
export const readList = (text: string): string[] => [
  ...new Set(text.replace(/^\uFEFF/, '').split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '' && !line.startsWith('#'))),
];

export interface ApprovalCheck {
  /** Draft home recipes on the list. */
  toApprove: { id: string; name: string }[];
  alreadyApproved: string[];
  problems: string[];
}

/** Read only. */
export async function checkList(names: string[]): Promise<ApprovalCheck> {
  const result: ApprovalCheck = { toApprove: [], alreadyApproved: [], problems: [] };
  if (names.length === 0) result.problems.push('The list is empty');
  for (const name of names) {
    const found = await RecipeModel.find({ name }).select('name status hidden source').lean();
    const [recipe] = found;
    if (!recipe) result.problems.push(`${name}: not found`);
    else if (found.length > 1) result.problems.push(`${name}: ${found.length} dishes have this name`);
    else if (!recipe.source) result.problems.push(`${name}: not a home recipe`);
    else if (recipe.hidden) result.problems.push(`${name}: hidden`);
    else if (recipe.status === 'approved') result.alreadyApproved.push(name);
    else if (recipe.status !== 'draft') result.problems.push(`${name}: ${recipe.status}, not draft`);
    else result.toApprove.push({ id: recipe._id.toString(), name });
  }
  return result;
}

export async function approveRecipes(names: string[], apply: boolean, options: Pick<ApplyOptions, 'ask' | 'log' | 'backupRoot'> = {}): Promise<boolean> {
  const log = options.log ?? console.log;
  const { toApprove, alreadyApproved, problems } = await checkList(names);
  for (const { name } of toApprove) log(`${name}: ${apply ? 'to approve' : 'would be approved'}`);
  for (const name of alreadyApproved) log(`${name}: already approved`);
  if (problems.length > 0) throw new Error(`Nothing was approved. Please correct the list:\n${problems.map((p) => `  ${p}`).join('\n')}`);
  if (!apply) {
    log(`\n${toApprove.length} to approve. Nothing was saved. Add --apply to save.`);
    return false;
  }
  return applyWithBackup({
    ...options,
    changes: toApprove.length,
    reason: 'approve-recipes',
    write: () => RecipeModel.updateMany({ _id: { $in: toApprove.map((r) => r.id) }, status: 'draft' }, { $set: { status: 'approved' } }),
  });
}

async function main(): Promise<void> {
  const at = process.argv.indexOf('--list');
  const apply = process.argv.includes('--apply');
  if (at < 0) {
    if (apply) throw new Error('Add --list with the file of dishes to approve');
    const drafts = await RecipeModel.find({ status: 'draft', source: { $exists: true } }).select('name').sort({ name: 1 }).lean();
    console.log(`# Home recipes that are still draft: ${drafts.length}\n${drafts.map((r) => r.name).join('\n')}`);
    return;
  }
  const file = process.argv[at + 1];
  if (!file || file.startsWith('--')) throw new Error('Add the file name after --list');
  // npm runs this in apps/api, but the owner types a path from where they are.
  await approveRecipes(readList(await readFile(path.resolve(process.env.INIT_CWD ?? '.', file), 'utf-8')), apply);
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await runOnDevDatabase(main);
