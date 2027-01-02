import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs/promises';
import mongoose, { Types } from 'mongoose';
import pino from 'pino';
import dotenv from 'dotenv';
import type { ZodError } from 'zod';
import {
  foodInputSchema,
  portionMeasureInputSchema,
  groceryItemInputSchema,
  recipeInputSchema,
  computeRecipeNutrition,
  type FoodNutritionSource,
} from '@eat2goal/shared';
import { loadEnv } from './config/env.js';
import { FoodModel } from './models/Food.js';
import { PortionMeasureModel } from './models/PortionMeasure.js';
import { GroceryItemModel } from './models/GroceryItem.js';
import { MealPlanModel } from './models/MealPlan.js';
import { PantryModel } from './models/Pantry.js';
import { RecipeModel } from './models/Recipe.js';
import { UserModel } from './models/User.js';
import { computeCostPerServing, toFoodSource } from './routes/admin/recipeComputation.js';
import { readAllRecipes } from './scripts/checkRecipes.js';
import { safeMessage } from './scripts/safeApply.js';

const SAMPLE_SOURCE = 'Sample data';
const SAMPLE_TAG = 'sample';

export interface SkippedRow {
  collection: 'foods' | 'portionMeasures' | 'groceryItems' | 'recipes';
  index: number;
  name?: string;
  reason: string;
}

export interface ImportSummary {
  inserted: Record<'foods' | 'portionMeasures' | 'groceryItems' | 'recipes', number>;
  skipped: SkippedRow[];
  /** Sample grocery items that were not added or changed, because an item saved by hand is there. */
  keptByHand: string[];
}

interface RawGroceryItem {
  name?: string;
  foodIds?: string[];
  packSizes?: { label: string; grams: number }[];
  shelfLifeDays?: number;
  pricePer100g?: number;
  priceSource?: string;
}

interface RawRecipe {
  name?: string;
  /** The name before a rename. A saved recipe with it is renamed, so its id (and every plan that uses it) stays. */
  previousName?: string;
  seasonings?: unknown;
  hidden?: boolean;
  mainSide?: string;
  sameDish?: string;
  source?: unknown;
  optionalItems?: string[];
  plainOil?: boolean;
  onlyIfPicked?: string;
  ingredients?: { foodName: string; rawGrams: number }[];
  mealTypes?: string[];
  regions?: string[];
  styles?: string[];
  tags?: string[];
  servingMeasure?: { portionMeasureName: string; quantity: number };
}

export interface SampleDataInput {
  foods: unknown[];
  portionMeasures: unknown[];
  groceryItems: unknown[];
  recipes: unknown[];
}

export interface ImportOptions {
  /**
   * Development only: import recipes as 'approved' instead of 'draft', so the planner can use them.
   * Refuses to run when NODE_ENV=production.
   */
  approveRecipes?: boolean;
}

export const APPROVE_RECIPES_PRODUCTION_ERROR =
  '--approve-recipes is for development only and cannot run when NODE_ENV=production';

export const SEED_PRODUCTION_ERROR = 'Refusing to run the sample-data import with NODE_ENV=production';

/**
 * The grocery items a person saved: with a real price, or not one of our sample items at all. The seed never changes or
 * deletes them. Everything else is a sample.
 */
function savedByHand(groceryItems: unknown[]) {
  return GroceryItemModel.find({ $or: [{ priceSource: { $ne: 'mock' } }, { name: { $nin: groceryItems.map(rowName) } }] }).lean();
}

function summarizeIssues(error: ZodError): string {
  return error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
}

const hasSource = (row: unknown) => typeof row === 'object' && row !== null && 'source' in row;

function rowName(row: unknown): string | undefined {
  return typeof row === 'object' && row !== null && 'name' in row && typeof row.name === 'string'
    ? row.name
    : undefined;
}

/**
 * Validates and upserts the given sample-data rows. Foods and portion measures are matched
 * by name first so grocery items / recipes (which reference them by name in the JSON files,
 * since real ObjectIds don't exist until insert time) can be resolved before validation.
 */
export async function importSampleData(
  data: SampleDataInput,
  options: ImportOptions = {},
): Promise<ImportSummary> {
  if (options.approveRecipes && process.env.NODE_ENV === 'production') {
    throw new Error(APPROVE_RECIPES_PRODUCTION_ERROR);
  }
  const recipeStatus = options.approveRecipes ? 'approved' : 'draft';
  const inserted = { foods: 0, portionMeasures: 0, groceryItems: 0, recipes: 0 };
  const skipped: SkippedRow[] = [];
  const keptByHand: string[] = [];

  const foodIdByName = new Map<string, Types.ObjectId>();
  for (let index = 0; index < data.foods.length; index++) {
    const row = data.foods[index];
    const result = foodInputSchema.safeParse(row);
    if (!result.success) {
      skipped.push({
        collection: 'foods',
        index,
        name: rowName(row),
        reason: summarizeIssues(result.error),
      });
      continue;
    }

    // These file values are only starting values: a saved one (for example edited by an admin) is kept.
    const { densityGPerMl, gramsPerPiece, gramsPerBunch, ediblePart, ...value } = { ...result.data, source: hasSource(row) ? result.data.source : SAMPLE_SOURCE };
    const doc = await FoodModel.findOneAndUpdate(
      { name: value.name },
      { $set: value },
      { upsert: true, returnDocument: 'after' },
    );
    if (!doc) {
      throw new Error(`Failed to upsert food "${value.name}"`);
    }
    for (const [field, start] of Object.entries({ densityGPerMl, gramsPerPiece, gramsPerBunch, ediblePart })) {
      if (start !== undefined) {
        await FoodModel.updateOne({ _id: doc._id, [field]: { $exists: false } }, { $set: { [field]: start } });
      }
    }
    foodIdByName.set(value.name, doc._id);
    inserted.foods++;
  }

  const portionMeasureIdByName = new Map<string, Types.ObjectId>();
  for (let index = 0; index < data.portionMeasures.length; index++) {
    const row = data.portionMeasures[index];
    const result = portionMeasureInputSchema.safeParse(row);
    if (!result.success) {
      skipped.push({
        collection: 'portionMeasures',
        index,
        name: rowName(row),
        reason: summarizeIssues(result.error),
      });
      continue;
    }

    const value = result.data;
    const doc = await PortionMeasureModel.findOneAndUpdate(
      { name: value.name },
      { $set: value },
      { upsert: true, returnDocument: 'after' },
    );
    if (!doc) {
      throw new Error(`Failed to upsert portion measure "${value.name}"`);
    }
    portionMeasureIdByName.set(value.name, doc._id);
    inserted.portionMeasures++;
  }

  const byHand = await savedByHand(data.groceryItems);
  const namesByHand = new Set(byHand.map((item) => item.name));
  const foodsByHand = new Set(byHand.flatMap((item) => item.foodIds.map(String)));
  for (let index = 0; index < data.groceryItems.length; index++) {
    const row = data.groceryItems[index] as RawGroceryItem;
    const resolvedFoodIds: string[] = [];
    const unresolvedName = (row.foodIds ?? []).find((foodName) => {
      const id = foodIdByName.get(foodName);
      if (id) {
        resolvedFoodIds.push(id.toString());
      }
      return !id;
    });
    if (unresolvedName) {
      skipped.push({
        collection: 'groceryItems',
        index,
        name: row.name,
        reason: `unknown food name "${unresolvedName}"`,
      });
      continue;
    }

    const result = groceryItemInputSchema.safeParse({ ...row, foodIds: resolvedFoodIds });
    if (!result.success) {
      skipped.push({
        collection: 'groceryItems',
        index,
        name: row.name,
        reason: summarizeIssues(result.error),
      });
      continue;
    }

    // A second item for the same food would compete with the real price, so the sample is left out.
    if (namesByHand.has(result.data.name) || result.data.foodIds.some((id) => foodsByHand.has(id))) {
      keptByHand.push(result.data.name);
      continue;
    }

    await GroceryItemModel.findOneAndUpdate(
      { name: result.data.name },
      { $set: result.data },
      { upsert: true },
    );
    inserted.groceryItems++;
  }

  for (let index = 0; index < data.recipes.length; index++) {
    const row = data.recipes[index] as RawRecipe;

    const ingredients: { foodId: string; rawGrams: number }[] = [];
    const unresolvedFoodName = (row.ingredients ?? []).find((ingredient) => {
      const id = foodIdByName.get(ingredient.foodName);
      if (id) {
        ingredients.push({ foodId: id.toString(), rawGrams: ingredient.rawGrams });
      }
      return !id;
    });
    if (unresolvedFoodName) {
      skipped.push({
        collection: 'recipes',
        index,
        name: row.name,
        reason: `unknown food name "${unresolvedFoodName.foodName}"`,
      });
      continue;
    }

    const portionMeasureId = row.servingMeasure
      ? portionMeasureIdByName.get(row.servingMeasure.portionMeasureName)
      : undefined;
    if (!portionMeasureId) {
      skipped.push({
        collection: 'recipes',
        index,
        name: row.name,
        reason: `unknown portion measure name "${row.servingMeasure?.portionMeasureName}"`,
      });
      continue;
    }

    const candidate = {
      name: row.name,
      ingredients,
      mealTypes: row.mealTypes,
      regions: row.regions,
      styles: row.styles,
      tags: Array.from(new Set([...(row.tags ?? []), SAMPLE_TAG])),
      servingMeasure: {
        portionMeasureId: portionMeasureId.toString(),
        quantity: row.servingMeasure?.quantity,
      },
      status: recipeStatus,
      seasonings: row.seasonings,
      hidden: row.hidden,
      mainSide: row.mainSide,
      sameDish: row.sameDish,
      source: row.source,
      optionalItems: row.optionalItems,
      plainOil: row.plainOil,
      onlyIfPicked: row.onlyIfPicked,
    };

    const result = recipeInputSchema.safeParse(candidate);
    if (!result.success) {
      skipped.push({
        collection: 'recipes',
        index,
        name: row.name,
        reason: summarizeIssues(result.error),
      });
      continue;
    }

    const foodDocs = await FoodModel.find({
      _id: { $in: result.data.ingredients.map((ingredient) => ingredient.foodId) },
    });
    const foodsById: Record<string, FoodNutritionSource> = {};
    for (const doc of foodDocs) {
      foodsById[doc._id.toString()] = toFoodSource(doc);
    }
    const nutrition = computeRecipeNutrition({ ingredients: result.data.ingredients, seasonings: result.data.seasonings }, foodsById);

    // Steps and cooking time are written by the team in the admin API, not in the sample file, so an import
    // never sets them: a new recipe gets the empty defaults, an existing one keeps what was saved.
    const fields: Partial<typeof result.data> = { ...result.data };
    delete fields.steps;
    delete fields.cookMinutes;
    if (row.previousName && !(await RecipeModel.exists({ name: result.data.name }))) {
      await RecipeModel.updateOne({ name: row.previousName }, { $set: { name: result.data.name } });
    }
    await RecipeModel.findOneAndUpdate(
      { name: result.data.name },
      {
        $set: {
          ...fields,
          status: recipeStatus,
          computed: {
            nutrition: {
              kcal: nutrition.kcal,
              protein: nutrition.protein,
              carbs: nutrition.carbs,
              fat: nutrition.fat,
              fibre: nutrition.fibre,
            },
            dietType: nutrition.dietType,
            jainSafe: nutrition.jainSafe,
            allergens: nutrition.allergens,
            costPerServing: await computeCostPerServing(result.data.ingredients),
          },
        },
      },
      { upsert: true },
    );
    inserted.recipes++;
  }

  return { inserted, skipped, keptByHand };
}

async function readJsonFile(relativePath: string): Promise<unknown[]> {
  const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const fullPath = path.join(apiRoot, relativePath);
  const raw = await fs.readFile(fullPath, 'utf-8');
  return JSON.parse(raw) as unknown[];
}

/** Throws if a person already uses this database: the seed would delete the foods and recipes their data points to. Read only. */
async function refuseIfInUse(byHand: number): Promise<void> {
  const found = Object.entries({
    users: await UserModel.countDocuments(),
    plans: await MealPlanModel.countDocuments(),
    'home food lists': await PantryModel.countDocuments(),
    'grocery items saved by hand': byHand,
  }).filter(([, count]) => count > 0);
  if (found.length === 0) return;
  throw new Error(
    `Refusing to seed: this database is in use (${found.map(([what, count]) => `${what}: ${count}`).join(', ')}). The seed deletes foods and recipes, ` +
      'so saved plans and food at home would lose them. Nothing was changed. To add new foods and dishes safely, run: ' +
      'npm run update-recipes --workspace=@eat2goal/api',
  );
}

/**
 * Clears the sample collections and imports the sample data again. Only for a database that nobody uses yet: it refuses
 * before the first delete if there is a user, a plan, food at home or a grocery item saved by hand. There is no way around
 * it. Never in production.
 */
export async function seedDatabase(data: SampleDataInput, options: ImportOptions, log: (line: string) => void): Promise<ImportSummary> {
  if (process.env.NODE_ENV === 'production') throw new Error(SEED_PRODUCTION_ERROR);
  log(`Database: ${mongoose.connection.name}`);

  const byHand = await savedByHand(data.groceryItems);
  await refuseIfInUse(byHand.length);
  // `byHand` is empty here. The filters stay as a second guard.
  await GroceryItemModel.deleteMany({ _id: { $nin: byHand.map((item) => item._id) } });
  await FoodModel.deleteMany({ _id: { $nin: byHand.flatMap((item) => item.foodIds) } });
  await PortionMeasureModel.deleteMany({});
  await RecipeModel.deleteMany({});
  log(`Cleared foods, portionMeasures, groceryItems and recipes. Kept ${byHand.length} grocery item(s) saved by hand, with their foods`);

  return importSampleData(data, options);
}

async function main(): Promise<void> {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  dotenv.config({ path: path.join(repoRoot, '.env') });

  const env = loadEnv();
  const logger = pino({ level: env.LOG_LEVEL });
  const approveRecipes = process.argv.includes('--approve-recipes');

  if (approveRecipes && env.NODE_ENV === 'production') {
    logger.error(APPROVE_RECIPES_PRODUCTION_ERROR);
    process.exit(1);
  }

  if (env.NODE_ENV === 'production') {
    logger.error(SEED_PRODUCTION_ERROR);
    process.exit(1);
  }

  const [foods, portionMeasures, groceryItems, recipes] = await Promise.all([
    readJsonFile('data/foods.json'),
    readJsonFile('data/portionMeasures.json'),
    readJsonFile('data/groceryItems.json'),
    readAllRecipes(),
  ]);

  await mongoose.connect(env.MONGODB_URI);
  logger.info('Connected to MongoDB for sample-data import');

  try {
    const summary = await seedDatabase({ foods, portionMeasures, groceryItems, recipes }, { approveRecipes }, (line) => logger.warn(line));

    logger.info(summary.inserted, 'Sample data import finished');
    logger.info(
      `Recipes imported as ${approveRecipes ? 'approved (dev flag)' : 'draft'}. ${await GroceryItemModel.countDocuments({ priceSource: 'mock' })} grocery item(s) use mock prices: replace them before launch`,
    );
    if (summary.skipped.length > 0) {
      logger.warn(
        { skipped: summary.skipped },
        `Skipped ${summary.skipped.length} row(s) — see details above`,
      );
      for (const row of summary.skipped) {
        logger.warn(
          `  [${row.collection}][${row.index}] ${row.name ?? '(unnamed)'}: ${row.reason}`,
        );
      }
    }
  } finally {
    await mongoose.disconnect();
  }
}

const isMainModule =
  process.argv[1] !== undefined && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);

if (isMainModule) {
  main().catch((error: unknown) => {
    console.error('Sample-data import failed:', safeMessage(error));
    process.exit(1);
  });
}
