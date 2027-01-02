import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LEAVE_OUT,
  LEAVE_OUT_IDS,
  dietFits,
  foodInputSchema,
  groceryItemInputSchema,
  portionMeasureInputSchema,
  recipeInputSchema,
  recipeSeasoningsSchema,
  stepsWithout,
  type Allergen,
  type MainSideId,
  type MealType,
  type RecipeInput,
  type RecipeSeasonings,
  type Region,
  type UserDietType,
} from '@eat2goal/shared';
import { FoodModel } from '../models/Food.js';
import { GroceryItemModel } from '../models/GroceryItem.js';
import { MealPlanModel } from '../models/MealPlan.js';
import { PortionMeasureModel } from '../models/PortionMeasure.js';
import { RecipeModel, type RecipeDocument } from '../models/Recipe.js';
import { useHealthKeyOfEnv } from '../services/healthVault.js';
import { readAllDiets } from '../services/profile/profileStore.js';
import { withCurrentSafety } from '../services/planner/recipeSafety.js';
import { computeRecipeComputedFields, plainSeasonings, toFoodSource } from '../routes/admin/recipeComputation.js';
import { readAllRecipes, readDataFile, type FileRecipe } from './checkRecipes.js';
import { applyWithBackup, runOnDevDatabase, type ApplyOptions } from './safeApply.js';

/**
 * Brings a database that is already in use up to date with the files in data/:
 * - foods: adds new ones, fills an empty display name, adds missing allergens. Nutrition values are never changed.
 * - grocery items: adds new ones (mock prices).
 * - portion measures: adds new ones, such as "1 piece". Saved ones are never changed.
 * - recipes: renames (the id, the status and the grams stay), records the masala where nothing is recorded, computes
 *   the numbers, allergens and Jain flag again, links versions of the same dish, and adds new dishes (also the home
 *   recipes of data/realRecipes.json) as DRAFT for a person to approve.
 * - hidden dishes: marked as hidden, unless an admin already chose for that dish. Saved plans keep them.
 * It never deletes anything.
 *
 *   npm run update-recipes --workspace=@eat2goal/api              shows what would change, writes nothing
 *   npm run update-recipes --workspace=@eat2goal/api -- --apply   asks for "yes", makes a backup, then saves it
 */
type RawFood = { name: string } & Record<string, unknown>;
type RawGroceryItem = { name: string; foodIds: string[] } & Record<string, unknown>;
type RawRecipe = FileRecipe & { sameDish?: string; onlyIfPicked?: string; mainSide?: MainSideId; mealTypes: MealType[] } & { servingMeasure: { portionMeasureName: string; quantity: number } } & Record<string, unknown>;
export interface UpdateData {
  foods: RawFood[];
  groceryItems: RawGroceryItem[];
  /** Missing: no measure is added. */
  portionMeasures?: { name: string; grams?: number; ml?: number; measured?: boolean }[];
  recipes: RawRecipe[];
}

export interface UpdateResult {
  report: string[];
  counts: { new: number; changed: number; unchanged: number; skipped: number; removed: number; onlyInDatabase: number };
  /** Foods, grocery items and portion measures that are new or changed. */
  otherChanges: number;
  /** Each saved recipe as it is after the update. In a preview: as it would be. */
  after: Map<string, SavedRecipe>;
  changedIds: Set<string>;
}
type SavedRecipe = Pick<RecipeDocument, 'name' | 'ingredients' | 'computed' | 'steps'> & { seasonings: RecipeSeasonings };

export async function updateRecipes(data: UpdateData, apply: boolean): Promise<UpdateResult> {
  const report: string[] = [];
  const counts = { new: 0, changed: 0, unchanged: 0, skipped: 0, removed: 0, onlyInDatabase: 0 };
  let otherChanges = 0;
  const after: UpdateResult['after'] = new Map();
  const changedIds = new Set<string>();
  const say = (what: string, done: string, planned: string) => report.push(`${what}: ${apply ? done : planned}`);

  // ---- Foods ----
  const foodIds = new Map<string, string>();
  const newFoods = new Set<string>();
  for (const row of data.foods) {
    const input = foodInputSchema.parse(row);
    const saved = await FoodModel.findOne({ name: input.name });
    if (!saved) {
      newFoods.add(input.name);
      otherChanges += 1;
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
    if (!saved.isModified()) continue;
    otherChanges += 1;
    if (apply) await saved.save();
  }

  // ---- Grocery items ----
  for (const row of data.groceryItems) {
    if (await GroceryItemModel.exists({ name: row.name })) continue;
    // Another item may sell this food already, with a real price.
    const ids = row.foodIds.flatMap((name) => foodIds.get(name) ?? []);
    if (ids.length > 0 && (await GroceryItemModel.exists({ foodIds: { $in: ids } }))) continue;
    otherChanges += 1;
    if (apply) await GroceryItemModel.create(groceryItemInputSchema.parse({ ...row, foodIds: ids }));
    say(`Grocery item ${row.name}`, 'added (mock price)', 'would be added (mock price)');
  }

  // ---- Recipes ----
  const measures = new Map((await PortionMeasureModel.find().lean()).map((m) => [m.name, m._id.toString()]));
  for (const row of data.portionMeasures ?? []) {
    if (measures.has(row.name)) continue;
    const input = portionMeasureInputSchema.parse(row);
    otherChanges += 1;
    // In a preview the name stands for the id: nothing is saved with it.
    measures.set(input.name, apply ? (await PortionMeasureModel.create(input))._id.toString() : input.name);
    say(`Portion measure ${input.name}`, 'added', 'would be added');
  }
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
      if (row.hidden && saved.hidden === undefined) {
        changes.push('hidden: not planned or suggested any more');
        saved.hidden = true;
      }
      if (row.sameDish && !saved.sameDish) {
        changes.push(`linked as the same dish: ${row.sameDish}`);
        saved.sameDish = row.sameDish;
      }
      if (row.onlyIfPicked && !saved.onlyIfPicked) {
        changes.push(`planned only for users who picked ${row.onlyIfPicked}`);
        saved.onlyIfPicked = row.onlyIfPicked;
      }
      if (saved.source && row.mainSide && saved.mainSide !== row.mainSide) {
        changes.push(`eaten with ${row.mainSide}`);
        saved.mainSide = row.mainSide;
      }
      // An approved recipe keeps the meals an admin approved it for.
      if (saved.source && saved.status === 'draft' && [...saved.mealTypes].sort().join() !== [...row.mealTypes].sort().join()) {
        changes.push(`planned at ${row.mealTypes.join(', ')}`);
        saved.mealTypes = [...row.mealTypes];
      }
      if (saved.source && saved.status === 'draft' && [...saved.regions].sort().join() !== [...row.regions].sort().join()) {
        changes.push(`regions: ${row.regions.join(', ')}`);
        saved.regions = row.regions as Region[];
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
      const id = saved._id.toString();
      after.set(id, { name: saved.name, ingredients: saved.ingredients, steps: saved.steps, seasonings: plainSeasonings(saved.seasonings), computed: next });
      if (changes.length === 0) {
        counts.unchanged += 1;
        continue;
      }
      counts.changed += 1;
      changedIds.add(id);
      if (apply) {
        saved.computed = next;
        await saved.save(); // the status stays: the dish itself did not change
      }
      say(`Recipe ${row.previousName ?? row.name}`, changes.join('; '), `would change: ${changes.join('; ')}`);
      continue;
    }
    if (row.previousName) {
      report.push(`Recipe ${row.previousName}: not found, skipped`);
      counts.skipped += 1; // deleted on purpose, so it is not added again
      continue;
    }
    const measureId = measures.get(row.servingMeasure.portionMeasureName);
    const unknown = row.ingredients.find((i) => !foodIds.has(i.foodName) && !newFoods.has(i.foodName));
    if (!measureId || unknown) {
      report.push(`Recipe ${row.name}: skipped, ${unknown ? `food "${unknown.foodName}"` : `measure "${row.servingMeasure.portionMeasureName}"`} not found`);
      counts.skipped += 1;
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
    counts.new += 1;
    say(`Recipe ${row.name}`, 'added as draft', 'would be added as draft');
  }

  // Recipes that are not in the files stay as they are: an admin may have made them. Nothing is ever removed.
  const inFiles = new Set(data.recipes.flatMap((r) => [r.name, r.previousName]));
  for (const recipe of await RecipeModel.find().lean()) {
    if (after.has(recipe._id.toString()) || inFiles.has(recipe.name)) continue;
    counts.onlyInDatabase += 1;
    after.set(recipe._id.toString(), { ...recipe, seasonings: plainSeasonings(recipe.seasonings) });
    report.push(`Recipe ${recipe.name}: not in the files, kept`);
  }
  // A user with this allergy never gets such a dish, so an admin should reword the step.
  for (const { name, steps, seasonings } of after.values()) {
    for (const id of LEAVE_OUT_IDS) {
      if (seasonings?.some((s) => s.id === id) && stepsWithout(steps ?? [], [id]) === null) report.push(`Recipe ${name}: its steps cannot be shown without ${LEAVE_OUT[id]}, please reword them`);
    }
  }
  return { report, counts, otherChanges, after, changedIds };
}

/**
 * What the update means for plans that are already saved. A plan keeps its own names, numbers and grocery list. Its dishes
 * are checked against the diet and allergies again, so a dish may stop fitting its user. Read only, and no user is named.
 */
export async function savedPlanEffects({ after, changedIds }: Pick<UpdateResult, 'after' | 'changedIds'>, today: Date): Promise<string[]> {
  const plans = await MealPlanModel.find().select('userId weekStart status days').lean();
  const profiles = await readAllDiets();
  const foods = Object.fromEntries((await FoodModel.find().lean()).map((f) => [f._id.toString(), toFoodSource(f)]));
  const current = plans.filter((p) => p.weekStart > new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000));
  const lines = [`Saved plans: ${plans.length} (${current.length} for this week or later)`];
  let changed = 0;
  let missing = 0;
  let noLongerFit = 0;
  const reasons = new Set<string>();
  for (const plan of current) {
    const profile = profiles.get(plan.userId.toString());
    const ids = new Set(plan.days.flatMap((d) => d.meals.flatMap((m) => (m.recipeId ? [m.recipeId.toString()] : []))));
    if ([...ids].some((id) => changedIds.has(id))) changed += 1;
    let bad = false;
    for (const id of ids) {
      const recipe = after.get(id);
      if (!recipe) {
        missing += 1;
        continue;
      }
      if (!profile?.dietType) continue;
      const allergies = (profile.allergens ?? []) as Allergen[];
      const safe = withCurrentSafety(
        {
          ingredients: recipe.ingredients.map((i) => ({ foodId: i.foodId.toString(), rawGrams: i.rawGrams })),
          allergens: recipe.computed.allergens,
          jainSafe: recipe.computed.jainSafe,
          seasonings: recipe.seasonings,
          steps: recipe.steps ?? [],
        },
        foods,
        allergies,
      );
      const blocked = allergies.filter((a) => safe.allergens.includes(a));
      const dietOk = dietFits({ dietType: recipe.computed.dietType, jainSafe: safe.jainSafe }, { dietType: profile.dietType as UserDietType });
      if (dietOk && blocked.length === 0) continue;
      bad = true;
      reasons.add(`  ${recipe.name}: ${dietOk ? `has or may have ${blocked.join(', ')}` : `does not fit the ${profile.dietType} diet`}`);
    }
    if (bad) noLongerFit += 1;
  }
  lines.push(
    `  with a dish that changes: ${changed} (their saved names, numbers and grocery lists stay the same)`,
    `  with a dish that does not fit its user after the update: ${noLongerFit}`,
    `  dishes in these plans that no longer exist: ${missing}`,
    ...[...reasons].sort(),
  );
  return lines;
}

/** Shows what would change. With `apply` it then asks for "yes", makes a backup and saves. */
export async function previewAndUpdate(data: UpdateData, apply: boolean, options: Pick<ApplyOptions, 'ask' | 'log' | 'backupRoot'> = {}): Promise<boolean> {
  const log = options.log ?? console.log;
  const preview = await updateRecipes(data, false);
  for (const line of preview.report) log(line);
  const { counts } = preview;
  log(`\nRecipes: ${counts.new} new (as draft), ${counts.changed} changed, ${counts.removed} removed, ${counts.unchanged} the same, ${counts.skipped} skipped, ${counts.onlyInDatabase} only in the database (kept)`);
  log(`Foods and grocery items: ${preview.otherChanges} new or changed`);
  for (const line of await savedPlanEffects(preview, new Date())) log(line);
  if (!apply) {
    log('Nothing was saved. Add -- --apply to save.');
    return false;
  }
  return applyWithBackup({
    ...options,
    changes: counts.new + counts.changed + preview.otherChanges,
    reason: 'update-recipes',
    write: () => updateRecipes(data, true),
  });
}

async function main(): Promise<void> {
  useHealthKeyOfEnv(); // to check saved plans against the diet and allergies of their users
  await previewAndUpdate({ foods: await readDataFile('foods'), groceryItems: await readDataFile('groceryItems'), portionMeasures: await readDataFile('portionMeasures'), recipes: await readAllRecipes() }, process.argv.includes('--apply'));
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await runOnDevDatabase(main);
