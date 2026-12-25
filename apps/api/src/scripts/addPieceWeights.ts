import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { FoodModel } from '../models/Food.js';

/**
 * Adds the estimated piece and bunch weights from data/foods.json to foods that are already saved.
 * It only fills EMPTY fields. It never deletes anything or changes a saved value (the seed script clears collections,
 * this one does not).
 *
 *   npm run add-piece-weights --workspace=@eat2goal/api              shows what would change
 *   npm run add-piece-weights --workspace=@eat2goal/api -- --apply   saves it
 */
export interface WeightRow {
  name: string;
  gramsPerPiece?: number;
  gramsPerBunch?: number;
}

export async function addPieceWeights(rows: WeightRow[], apply: boolean): Promise<string[]> {
  const report: string[] = [];
  for (const row of rows) {
    for (const field of ['gramsPerPiece', 'gramsPerBunch'] as const) {
      const grams = row[field];
      if (grams === undefined) continue;
      const food = await FoodModel.findOne({ name: row.name }).lean();
      const label = `${row.name} ${field}`;
      if (!food) {
        report.push(`${label}: food not found, skipped`);
      } else if (food[field] !== undefined) {
        report.push(`${label}: already ${food[field]} g, kept`);
      } else {
        if (apply) {
          await FoodModel.updateOne({ _id: food._id, [field]: { $exists: false } }, { $set: { [field]: grams } });
        }
        report.push(`${label}: ${apply ? 'set to' : 'would be set to'} ${grams} g`);
      }
    }
  }
  return report;
}

async function main(): Promise<void> {
  const here = path.dirname(fileURLToPath(import.meta.url));
  dotenv.config({ path: path.resolve(here, '../../../../.env') });
  if (process.env.NODE_ENV === 'production') throw new Error('These weights are estimates: not for production.');
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is missing in .env');

  const apply = process.argv.includes('--apply');
  const rows = JSON.parse(await fs.readFile(path.resolve(here, '../../data/foods.json'), 'utf-8')) as WeightRow[];
  await mongoose.connect(process.env.MONGODB_URI);
  try {
    for (const line of await addPieceWeights(rows, apply)) console.log(line);
    if (!apply) console.log('Nothing was saved. Add -- --apply to save.');
  } finally {
    await mongoose.disconnect();
  }
}

const isMainModule =
  process.argv[1] !== undefined && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMainModule) {
  main().catch((error: unknown) => {
    console.error('Adding weights failed:', error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
