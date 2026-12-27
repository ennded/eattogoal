import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { foodInputSchema, groceryItemInputSchema, recipeInputSchema, recipeSeasoningsSchema, type RecipeInput } from '@eat2goal/shared';
import { FoodModel } from '../models/Food.js';
import { GroceryItemModel } from '../models/GroceryItem.js';
import { PortionMeasureModel } from '../models/PortionMeasure.js';
import { RecipeModel } from '../models/Recipe.js';
import { computeRecipeComputedFields, plainSeasonings } from '../routes/admin/recipeComputation.js';
import { readDataFile, type FileRecipe } from './checkRecipes.js';

/**
 * Brings a database that is already in use up to date with the files in data/:
 * - foods: adds new ones, fills an empty display name, adds missing allergens. Nutrition values are never changed.
 * - grocery items: adds new ones (mock prices).
 * - recipes: renames (the id, the status and the grams stay), records the masala where nothing is recorded, computes
 *   the numbers, allergens and Jain flag again, and adds new dishes as DRAFT for a person to approve.
 * It never deletes anything.
 *
 *   npm run update-recipes --workspace=@eat2goal/api              shows what would change, writes nothing
 *   npm run update-recipes --workspace=@eat2goal/api -- --apply   saves it
 */
type RawFood = { name: string } & Record<string, unknown>;
type RawGroceryItem = { name: string; foodIds: string[] } & Record<string, unknown>;
type RawRecipe = FileRecipe & { servingMeasure: { portionMeasureName: string; quantity: number } } & Record<string, unknown>;
export interface UpdateData {
  foods: RawFood[];
  groceryItems: RawGroceryItem[];
  recipes: RawRecipe[];
}

export async function updateRecipes(data: UpdateData, apply: boolean): Promise<string[]> {
  const report: string[] = [];
  const say = (what: string, done: string, planned: string) => report.push(`${what}: ${apply ? done : planned}`);

  // ---- Foods ----
  const foodIds = new Map<string, string>();
  const newFoods = new Set<string>();
  for (const row of data.foods) {
    const input = foodInputSchema.parse(row);
    const saved = await FoodModel.findOne({ name: input.name });
    if (!saved) {
      newFoods.add(input.name);
      if (apply) foodIds.set(input.name, (await FoodModel.create(input))._id.toString());
      say(`Food ${input.name}`, 'added', 'would be added');
      continue;
    }
    foodIds.set(input.name, saved._id.toString());
    if (!saved.displayName && input.displayName) {
      saved.displayName = input.displayName;
      say(`Food ${input.name}`, `shown as "${input.displayName}"`, `would be shown as "${input.displayName}"`);
    }
    const missing = input.allergens.filter((a) => !saved.allergens.includes(a));
    if (missing.length > 0) {
      saved.allergens = [...saved.allergens, ...missing];
      say(`Food ${input.name}`, `allergen added: ${missing.join(', ')}`, `allergen would be added: ${missing.join(', ')}`);
    }
    const changed = (['kcal', 'protein', 'carbs', 'fat', 'fibre'] as const).filter((k) => saved.per100g[k] !== input.per100g[k]);
    if (changed.length > 0) report.push(`Food ${input.name}: ${changed.join(', ')} differ from the file, kept as saved`);
    if (apply && saved.isModified()) await saved.save();
  }

  // ---- Grocery items ----
  for (const row of data.groceryItems) {
    if (await GroceryItemModel.exists({ name: row.name })) continue;
    // Another item may sell this food already, with a real price.
    const ids = row.foodIds.flatMap((name) => foodIds.get(name) ?? []);
    if (ids.length > 0 && (await GroceryItemModel.exists({ foodIds: { $in: ids } }))) continue;
    if (apply) await GroceryItemModel.create(groceryItemInputSchema.parse({ ...row, foodIds: ids }));
    say(`Grocery item ${row.name}`, 'added (mock price)', 'would be added (mock price)');
  }

  // ---- Recipes ----
  const measures = new Map((await PortionMeasureModel.find().lean()).map((m) => [m.name, m._id.toString()]));
  for (const row of data.recipes) {
    const saved = (await RecipeModel.findOne({ name: row.name })) ?? (row.previousName ? await RecipeModel.findOne({ name: row.previousName }) : null);
    const fileSeasonings = recipeSeasoningsSchema.parse(row.seasonings ?? null);
    if (saved) {
      const changes: string[] = [];
      if (saved.name !== row.name) {
        changes.push(`renamed to "${row.name}"`);
        saved.name = row.name;
      }
      if (plainSeasonings(saved.seasonings) === null && fileSeasonings !== null) {
        changes.push(`masala recorded: ${fileSeasonings.map((s) => (s.sure ? s.id : `${s.id} (not sure)`)).join(', ') || 'none'}`);
        saved.seasonings = fileSeasonings;
      }
      const before = saved.computed;
      const next = await computeRecipeComputedFields(
        saved.ingredients.map((i) => ({ foodId: i.foodId.toString(), rawGrams: i.rawGrams })),
        saved.servingMeasure.portionMeasureId.toString(),
        plainSeasonings(saved.seasonings),
      );
      if ([...before.allergens].sort().join() !== next.allergens.join()) changes.push(`allergens: ${next.allergens.join(', ') || 'none'}`);
      if (before.jainSafe !== next.jainSafe) changes.push(next.jainSafe ? 'now Jain-safe' : 'no longer Jain-safe');
      if (Math.abs(before.nutrition.kcal - next.nutrition.kcal) > 1 || Math.abs(before.nutrition.protein - next.nutrition.protein) > 0.2) {
        changes.push(`numbers: ${before.nutrition.kcal} kcal, ${before.nutrition.protein} g protein to ${next.nutrition.kcal} kcal, ${next.nutrition.protein} g`);
      }
      if (changes.length === 0) continue;
      if (apply) {
        saved.computed = next;
        await saved.save(); // the status stays: the dish itself did not change
      }
      say(`Recipe ${row.previousName ?? row.name}`, changes.join('; '), `would change: ${changes.join('; ')}`);
      continue;
    }
    if (row.previousName) {
      report.push(`Recipe ${row.previousName}: not found, skipped`); // deleted on purpose, so it is not added again
      continue;
    }
    const measureId = measures.get(row.servingMeasure.portionMeasureName);
    const unknown = row.ingredients.find((i) => !foodIds.has(i.foodName) && !newFoods.has(i.foodName));
    if (!measureId || unknown) {
      report.push(`Recipe ${row.name}: skipped, ${unknown ? `food "${unknown.foodName}"` : `measure "${row.servingMeasure.portionMeasureName}"`} not found`);
      continue;
    }
    if (apply) {
      const input: RecipeInput = recipeInputSchema.parse({
        ...row,
        ingredients: row.ingredients.map((i) => ({ foodId: foodIds.get(i.foodName), rawGrams: i.rawGrams })),
        servingMeasure: { portionMeasureId: measureId, quantity: row.servingMeasure.quantity },
        status: 'draft',
        seasonings: fileSeasonings,
      });
      await RecipeModel.create({ ...input, computed: await computeRecipeComputedFields(input.ingredients, measureId, input.seasonings) });
    }
    say(`Recipe ${row.name}`, 'added as draft', 'would be added as draft');
  }
  return report;
}

async function main(): Promise<void> {
  const here = path.dirname(fileURLToPath(import.meta.url));
  dotenv.config({ path: path.resolve(here, '../../../../.env') });
  if (process.env.NODE_ENV === 'production') throw new Error('New prices are mock prices: not for production.');
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is missing in .env');

  const apply = process.argv.includes('--apply');
  const data: UpdateData = { foods: await readDataFile('foods'), groceryItems: await readDataFile('groceryItems'), recipes: await readDataFile('recipes') };
  // Without this, connecting creates missing collections and indexes, also in a preview.
  await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false });
  try {
    console.log(`Database: ${mongoose.connection.name}`);
    for (const line of await updateRecipes(data, apply)) console.log(line);
    if (!apply) console.log('Nothing was saved. Add -- --apply to save.');
  } finally {
    await mongoose.disconnect();
  }
}

const isMainModule = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMainModule) {
  main().catch((error: unknown) => {
    console.error('Updating recipes failed:', error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
